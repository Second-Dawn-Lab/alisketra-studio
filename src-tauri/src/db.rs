//! The open databases (the actor library and project folders) and the SQL bridge for the data layer in src/data.
//! The rules about the data live there; this side only runs statements and keeps them transactional.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use anyhow::{anyhow, bail, Context, Result};
use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::{params_from_iter, Connection, OpenFlags};
use serde::Deserialize;
use serde_json::{Map, Number, Value};

#[derive(Debug, Deserialize)]
pub struct Statement {
    pub sql: String,
    #[serde(default)]
    pub params: Vec<Value>,
}

struct Entry {
    root: PathBuf,
    connection: Connection,
    /// How many opens have not been closed yet.
    users: u32,
}

/// Open databases, keyed by their folder as the front end names it.
#[derive(Default)]
pub struct Workspaces(Mutex<HashMap<String, Entry>>);

pub fn connect(file: &Path, create: bool) -> Result<Connection> {
    let mut flags = OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    if create {
        flags |= OpenFlags::SQLITE_OPEN_CREATE;
    }
    let connection = Connection::open_with_flags(file, flags)
        .with_context(|| format!("Could not open {}", file.display()))?;
    connection.busy_timeout(Duration::from_secs(5))?;
    // The default rollback journal keeps a closed project in one database file, easy to copy and zip.
    connection.pragma_update(None, "foreign_keys", true)?;
    Ok(connection)
}

impl Workspaces {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, Entry>> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Opens `root/file_name`, or counts another user of it. Returns the key to use from now on.
    pub fn open(&self, root: &Path, file_name: &str, create: bool) -> Result<String> {
        let root: PathBuf = root.components().collect(); // drops trailing separators
        let key = root
            .to_str()
            .context("This folder name cannot be used.")?
            .to_string();
        let mut open = self.lock();
        if let Some(entry) = open.get_mut(&key) {
            entry.users += 1;
            return Ok(key);
        }
        let file = root.join(file_name);
        if !create && !file.is_file() {
            bail!("There is no Alisketra project in {}", root.display());
        }
        let connection = connect(&file, create)?;
        // A file that is not a database is only noticed on the first read.
        connection
            .query_row("SELECT COUNT(*) FROM sqlite_master", [], |_| Ok(()))
            .map_err(|e| anyhow!("{} is damaged or not a database: {e}", file.display()))?;
        open.insert(
            key.clone(),
            Entry {
                root,
                connection,
                users: 1,
            },
        );
        Ok(key)
    }

    pub fn close(&self, key: &str) {
        let mut open = self.lock();
        if let Some(entry) = open.get_mut(key) {
            entry.users -= 1;
            if entry.users == 0 {
                open.remove(key);
            }
        }
    }

    /// The folder of an open workspace. Files are only touched inside open workspaces.
    pub fn root(&self, key: &str) -> Result<PathBuf> {
        self.lock()
            .get(key)
            .map(|e| e.root.clone())
            .context("That project is not open.")
    }

    pub fn with<T>(&self, key: &str, run: impl FnOnce(&mut Connection) -> Result<T>) -> Result<T> {
        let mut open = self.lock();
        let entry = open.get_mut(key).context("That project is not open.")?;
        run(&mut entry.connection)
    }

    pub fn select(
        &self,
        key: &str,
        sql: &str,
        params: &[Value],
    ) -> Result<Vec<Map<String, Value>>> {
        self.with(key, |connection| select(connection, sql, params))
    }

    /// Writes a copy of the database next to it; a copy that is already there is left alone.
    pub fn backup(&self, key: &str, file_name: &str) -> Result<()> {
        if !crate::paths::is_plain_name(file_name) || !file_name.ends_with("-backup.db") {
            bail!("That is not a name for a backup.");
        }
        let target = self.root(key)?.join(file_name);
        if target.exists() {
            return Ok(());
        }
        let target = target
            .to_str()
            .context("This folder name cannot be used.")?;
        self.with(key, |connection| {
            connection.execute("VACUUM INTO ?1", [target])?;
            Ok(())
        })
    }

    pub fn batch(&self, key: &str, statements: &[Statement]) -> Result<()> {
        self.with(key, |connection| batch(connection, statements))
    }
}

fn to_sql(value: &Value) -> Result<SqlValue> {
    Ok(match value {
        Value::Null => SqlValue::Null,
        Value::Bool(b) => SqlValue::Integer(i64::from(*b)),
        Value::Number(n) => match n.as_i64() {
            Some(i) => SqlValue::Integer(i),
            None => SqlValue::Real(n.as_f64().context("Number out of range")?),
        },
        Value::String(s) => SqlValue::Text(s.clone()),
        _ => bail!("A database value must be text, a number or empty."),
    })
}

fn select(connection: &Connection, sql: &str, params: &[Value]) -> Result<Vec<Map<String, Value>>> {
    let mut statement = connection.prepare(sql)?;
    if !statement.readonly() {
        bail!("Changes go through a batch.");
    }
    let names: Vec<String> = statement
        .column_names()
        .into_iter()
        .map(String::from)
        .collect();
    let values = params.iter().map(to_sql).collect::<Result<Vec<_>>>()?;
    let mut rows = statement.query(params_from_iter(values))?;
    let mut out = Vec::new();
    while let Some(row) = rows.next()? {
        let mut object = Map::new();
        for (i, name) in names.iter().enumerate() {
            let value = match row.get_ref(i)? {
                ValueRef::Null => Value::Null,
                ValueRef::Integer(n) => Value::from(n),
                ValueRef::Real(f) => Number::from_f64(f).map_or(Value::Null, Value::Number),
                ValueRef::Text(t) => Value::String(String::from_utf8_lossy(t).into_owned()),
                ValueRef::Blob(_) => bail!("The database holds data this app does not read."),
            };
            object.insert(name.clone(), value);
        }
        out.push(object);
    }
    Ok(out)
}

fn batch(connection: &mut Connection, statements: &[Statement]) -> Result<()> {
    // Dropped without a commit (any error) rolls everything back.
    let transaction = connection.transaction()?;
    for s in statements {
        let values = s.params.iter().map(to_sql).collect::<Result<Vec<_>>>()?;
        transaction.execute(&s.sql, params_from_iter(values))?;
    }
    transaction.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn statement(sql: &str, params: Vec<Value>) -> Statement {
        Statement {
            sql: sql.into(),
            params,
        }
    }

    #[test]
    fn a_batch_is_all_or_nothing_and_values_come_back() {
        let dir = crate::testdir::new("db");
        let ws = Workspaces::default();
        let key = ws.open(&dir, "project.db", true).unwrap();
        ws.batch(
            &key,
            &[
                statement("CREATE TABLE t (a TEXT, b INTEGER, c REAL, d TEXT)", vec![]),
                statement(
                    "INSERT INTO t VALUES (?, ?, ?, ?)",
                    vec![json!("ü"), json!(3), json!(1.5), Value::Null],
                ),
            ],
        )
        .unwrap();
        let failed = ws.batch(
            &key,
            &[
                statement("UPDATE t SET b = 9", vec![]),
                statement("INSERT INTO missing VALUES (1)", vec![]),
            ],
        );
        assert!(failed.is_err());
        let rows = ws.select(&key, "SELECT * FROM t", &[]).unwrap();
        assert_eq!(
            Value::Object(rows[0].clone()),
            json!({ "a": "ü", "b": 3, "c": 1.5, "d": null })
        );
        assert!(ws.select(&key, "DELETE FROM t RETURNING a", &[]).is_err());
    }

    #[test]
    fn a_backup_is_written_once_and_only_under_a_backup_name() {
        let dir = crate::testdir::new("db-backup");
        let ws = Workspaces::default();
        let key = ws.open(&dir, "project.db", true).unwrap();
        ws.batch(&key, &[statement("CREATE TABLE t (a)", vec![])])
            .unwrap();
        ws.backup(&key, "project.v1-backup.db").unwrap();
        ws.batch(&key, &[statement("CREATE TABLE later (a)", vec![])])
            .unwrap();
        ws.backup(&key, "project.v1-backup.db").unwrap();
        let copy = connect(&dir.join("project.v1-backup.db"), false).unwrap();
        let tables = select(&copy, "SELECT name FROM sqlite_master", &[]).unwrap();
        assert_eq!(tables.len(), 1);
        assert!(ws.backup(&key, "project.db").is_err());
        assert!(ws.backup(&key, "../x-backup.db").is_err());
    }

    #[test]
    fn a_workspace_stays_open_until_every_user_closed_it() {
        let dir = crate::testdir::new("db-users");
        let ws = Workspaces::default();
        let key = ws.open(&dir, "project.db", true).unwrap();
        assert_eq!(ws.open(&dir.join(""), "project.db", false).unwrap(), key);
        ws.close(&key);
        assert!(ws.root(&key).is_ok());
        ws.close(&key);
        assert!(ws.root(&key).is_err());
    }

    #[test]
    fn opening_never_creates_or_accepts_a_wrong_file() {
        let dir = crate::testdir::new("db-missing");
        let ws = Workspaces::default();
        assert!(ws.open(&dir, "project.db", false).is_err());
        assert!(!dir.join("project.db").exists());
        std::fs::write(
            dir.join("project.db"),
            "this is not a database, just some text".repeat(20),
        )
        .unwrap();
        assert!(ws.open(&dir, "project.db", false).is_err());
    }
}
