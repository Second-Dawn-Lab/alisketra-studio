// A placeholder doodle: round head, spiky hair, red scarf, mustard jacket.

export function Mascot({ size = 72 }: { size?: number }) {
  return (
    <svg
      className="mascot"
      width={size}
      height={(size * 52) / 44}
      viewBox="0 0 44 52"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 29h20l2 17H10z" fill="#E8A93A" />
      <path d="M17 46v4M27 46v4" />
      <circle cx="22" cy="17" r="10.5" fill="#F3D5B5" />
      {/* Hair and face keep their own dark ink, so they read on both themes. */}
      <path
        d="M11.5 15l1-9 5 4 4-8 4.5 7.5 5.5-4.5.8 10c-5.5-4.6-15.3-4.6-20.8 0z"
        fill="#6B4A32"
        stroke="#6B4A32"
      />
      <circle cx="18.5" cy="18" r="0.9" fill="#2B2620" stroke="#2B2620" />
      <circle cx="25.5" cy="18" r="0.9" fill="#2B2620" stroke="#2B2620" />
      <path d="M19.5 22q2.5 1.8 5 0" stroke="#2B2620" strokeWidth="1.4" />
      <path d="M13 26.5h18l-2.5 5.5h-13z" fill="#C2413A" />
      <path d="M27 31.5l3.5 9.5-5-1.5z" fill="#C2413A" />
    </svg>
  );
}
