// What every input field is for, with an example: the text behind its "i" button. Examples come from the built-in
// styles and from an actor as one might describe them.

export interface Hint {
  /** One sentence on what the field is for. */
  about: string;
  example: string;
}

export const HINTS = {
  // New project
  "project.name": {
    about: "What your project is called; it also names its folder.",
    example: "Last Ride",
  },
  "project.kind": {
    about: "What you are making, which decides whether it has a season and episodes.",
    example: "A series for stories told in parts, a reel for one short vertical video.",
  },
  "project.platform": {
    about: "Where it will be shown, which decides the shape of the pictures.",
    example: "Reels, for tall 9:16 pictures.",
  },
  "project.episodes": {
    about: "How many episode cards the season starts with; you can add more later.",
    example: "8",
  },
  "project.minutes": {
    about: "How long each episode should be, used to suggest the number of shots and words.",
    example: "2 minutes",
  },
  "export.format": {
    about: "How the exported file is named; both are the same zip of your project.",
    example: ".alisketra, so that a double-click opens it in the app.",
  },
  // Season and episodes
  "season.story": {
    about: "The whole story of the season, so that every episode fits into it.",
    example: "A boy misses the last bus and follows a light into the forest, night after night.",
  },
  "episode.title": {
    about: "The name of this episode.",
    example: "Footsteps",
  },
  "episode.story": {
    about: "The episode told as a short story, before it is cut into scenes.",
    example: "The last bus was supposed to come at ten. By quarter past, the road was still empty.",
  },
  "episode.summary": {
    about: "The episode in a nutshell, shown on its card.",
    example: "He finds the light in the forest and leaves the bus stop for the first time.",
  },
  "episode.minutes": {
    about: "How long this episode should be.",
    example: "2 minutes",
  },
  "script.title": {
    about: "A short name for this scene of the script.",
    example: "Waiting",
  },
  "script.place": {
    about: "Where this scene happens, so its facts stay true.",
    example: "Bus stop · night",
  },
  "script.lines": {
    about: "What the narrator says, one line for each picture.",
    example: "He sat down on the frozen bench.",
  },
  "scene.title": {
    about: "A short name for this group of shots.",
    example: "The sound",
  },
  "scene.place": {
    about: "Where all shots of this scene happen.",
    example: "Bus stop · night",
  },
  "shot.camera": {
    about: "How close and from where the picture is seen.",
    example: "Close-up, for a face; wide, to show the place.",
  },
  "shot.narration": {
    about: "What is said while this picture shows.",
    example: "Ten fifteen. Still nothing.",
  },
  "shot.characters": {
    about: "Who can be seen in this picture.",
    example: "Mark",
  },
  "shot.move": {
    about: "Puts this shot at the end of another scene.",
    example: "Scene 3 · The light",
  },
  // Places and story bible
  "place.name": {
    about: "What you call this location.",
    example: "Bus stop · night",
  },
  "place.facts": {
    about: "Things that stay true in every picture of this place, one per line.",
    example: "Glass shelter\nStreetlamp on the left",
  },
  "bible.fact": {
    about: "Something about the story that must not be contradicted.",
    example: "The last bus stopped running years ago.",
  },
  "bible.knownBy": {
    about: "Who knows this, in the story or watching it.",
    example: "The audience learns this in episode 9.",
  },
  "bible.from": {
    about: "The episode from which this is true.",
    example: "Episode 4",
  },
  // Cast
  "character.name": {
    about: "The name of this person in your story.",
    example: "Mark",
  },
  "character.actor": {
    about: "The actor from your studio library who plays this character.",
    example: "Actor_001",
  },
  "character.wardrobe": {
    about: "What this character usually wears in this story, drawn in the costume test.",
    example: "A mustard yellow puffer jacket, dark blue jeans, a red scarf and brown boots",
  },
  "project.style": {
    about: "How the places, props and shots of this project are drawn.",
    example: "Doodle: bold outlines, flat colours, cosy evening light.",
  },
  // Actors
  "actor.name": {
    about: "The actor’s name in your studio library, not the character’s name in a story.",
    example: "Sam",
  },
  "actor.age": {
    about: "Roughly how old the actor looks; actors are always adults.",
    example: "Senior",
  },
  "actor.gender": {
    about: "How the actor is drawn: man, woman or neither.",
    example: "Female",
  },
  "actor.body": {
    about: "The actor’s build.",
    example: "Slim",
  },
  "actor.height": {
    about: "How tall the actor is next to others.",
    example: "Tall",
  },
  "actor.face": {
    about:
      "Face, hair, skin and build in your words; leave clothes out, they belong to the character.",
    example: "Short messy black hair, thick eyebrows, warm brown skin, a round face with freckles",
  },
  "actor.features": {
    about: "What may never be missing: it is given extra weight in every picture of this actor.",
    example: "Round glasses, a white chest-length beard",
  },
  "actor.look": {
    about: "The drawing style of this actor, independent of any project.",
    example: "Storybook: soft watercolour with gentle edges.",
  },
  "actor.photos": {
    about: "Photos to start from, only of yourself or of people who agreed to this.",
    example: "A clear photo of a face, seen from the front.",
  },
  "actor.photoMode": {
    about:
      "Whether a photo only inspires a new person, the actor should look like them, or the photo itself is turned into the actor.",
    example: "Transform my photo, to become a character in the chosen look.",
  },
  "actor.likeness": {
    about:
      "Close draws the person as they are in the photo, in the look; Stylised makes a freer, caricature-like version of them.",
    example: "Close, to be recognised at once.",
  },
  "actor.outfit": {
    about:
      "What the actor wears in the photoshoot; the clothes of a story are set on its Cast screen.",
    example: "Custom: a worn brown leather jacket, black trousers and boots",
  },
  "actor.count": {
    about: "How many different candidates to draw at once.",
    example: "4",
  },
  "actor.notes": {
    about: "Anything you want to remember; it is never used for drawing.",
    example: "Voice should be soft and a little shy.",
  },
  // Redo
  "redo.change": {
    about: "What should be different; leave it empty for simply another try.",
    example: "Add round glasses, or: seen from the side, walking",
  },
  "redo.mode": {
    about:
      "A quick edit changes this picture and keeps the rest; a redraw starts the picture again.",
    example: "Quick edit for glasses or an expression, redraw for another pose.",
  },
  // Styles
  "style.name": {
    about: "What you call this style in your library.",
    example: "Noir Comic",
  },
  "style.prompt": {
    about: "How pictures are drawn: lines, colours, shading and texture, not what is in them.",
    example:
      "Noir comic book art: heavy black ink, halftone dot shading, black, white and grey with one deep red accent",
  },
  "style.mood": {
    about: "The feeling the pictures should have.",
    example: "Cosy, warm, cheerful",
  },
  "style.palette": {
    about: "The main colours.",
    example: "Dusty violet and rose dusk, sage green, brick red, honey lamp light",
  },
  "style.references": {
    about: "Up to four pictures that show the style, used for the style board only.",
    example: "A town, a room, a landscape and an object, without people.",
  },
  "style.scene": {
    about: "A scene of your own, drawn from words only, exactly as a shot would be.",
    example: "A boy waiting at a bus stop on a snowy night",
  },
  // Drawing and settings
  "draw.with": {
    about: "Who makes this picture: the engine on this computer, or a picture of your own.",
    example: "Upload, to use a drawing you made yourself.",
  },
  "settings.theme": {
    about: "How the app looks.",
    example: "Auto follows your computer’s light or dark setting.",
  },
  "settings.writer": {
    about: "Who helps with the writing once that is connected.",
    example: "Local model",
  },
  "settings.artist": {
    about: "The usual choice next to every Draw button.",
    example: "ComfyUI on this computer",
  },
  "settings.advanced": {
    about: "Shows folders, file names and other details most people never need.",
    example: "On, to see where the engine’s log is.",
  },
  "engine.address": {
    about: "Where ComfyUI listens on this computer.",
    example: "127.0.0.1:8188",
  },
  "engine.folder": {
    about: "Where ComfyUI is installed, so that the app can start it when you draw.",
    example: "D:\\ComfyUI_windows_portable",
  },
  "engine.idle": {
    about: "After this long without drawing the engine is stopped, which frees its memory.",
    example: "5 minutes",
  },
  "engine.modelPaths": {
    about: "A file that tells ComfyUI where models outside its folder are.",
    example: "D:\\models\\extra_model_paths.yaml",
  },
  "engine.options": {
    about: "Further options ComfyUI is started with.",
    example: "--cache-lru 300",
  },
  "engine.unet": {
    about: "The file name of the image model.",
    example: "qwen-image-edit-2511-Q4_K_M.gguf",
  },
  "engine.clip": {
    about: "The file name of the model that reads your words.",
    example: "Qwen2.5-VL-7B-Instruct-Q4_K_M.gguf",
  },
  "engine.vae": {
    about: "The file name of the model that turns the result into a picture.",
    example: "qwen_image_vae.safetensors",
  },
  "engine.lora": {
    about: "The file name of the speed-up model, or empty to draw without it.",
    example: "Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors",
  },
  // Side chat
  "chat.model": {
    about: "Which assistant would answer, once one is connected.",
    example: "Claude Code",
  },
  "chat.message": {
    about: "Your question about the screen you are on.",
    example: "Does this episode end on a strong hook?",
  },
} satisfies Record<string, Hint>;

export type HintKey = keyof typeof HINTS;
