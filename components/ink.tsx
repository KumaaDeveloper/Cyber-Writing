// Scalable two-ink frontispiece. Both inks follow the reader's palette.
export function Ink(){
  return <svg className="ink" aria-hidden="true" viewBox="0 0 500 440" fill="none">
    <defs>
      <pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(32)">
        <path d="M0 0V5" stroke="currentColor" strokeWidth="1.4"/>
      </pattern>
      <path id="star" d="M0-19Q1-1 15 0Q1 1 0 19Q-1 1-15 0Q-1-1 0-19Z" fill="currentColor"/>
    </defs>
    <circle cx="274" cy="211" r="157" fill="var(--sun)"/>
    <path d="M88 280A178 178 0 0 1 362 57M445 178a180 180 0 0 1-92 191" stroke="currentColor" opacity=".45" strokeDasharray="2 5"/>
    <ellipse cx="263" cy="221" rx="242" ry="89" transform="rotate(-22 263 221)" stroke="currentColor" strokeWidth="1.4"/>
    <circle cx="67" cy="260" r="6" fill="currentColor"/><circle cx="428" cy="100" r="5" fill="currentColor"/>
    <use href="#star" x="112" y="99"/><use href="#star" x="414" y="338"/><use href="#star" transform="translate(144 69) scale(.54)"/>
    <path className="ink-line" d="M167 316C68 332 9 396 88 393C164 390 213 313 145 354C90 388 201 391 264 383Q335 372 378 394" stroke="currentColor" strokeWidth="4" strokeLinecap="round"/>
    <g transform="translate(167 316) rotate(40)" stroke="var(--black)" strokeWidth="3" strokeLinejoin="round">
      <path d="M0 0Q-13-62-58-109L-34-179H34L58-109Q13-62 0 0Z" fill="var(--ivory)"/>
      <path d="M0 0Q13-62 58-109L34-179H13L35-109Z" fill="var(--black)"/>
      <path d="M-4-28L-44-110L-25-158H-9L-25-110Z" fill="url(#hatch)" color="#171716" stroke="none"/>
      <path d="M0 0V-95"/><circle cy="-97" r="9" fill="var(--black)"/>
      <path d="M-36-178L-42-289Q-42-333 0-333T42-289L36-178Z" fill="var(--black)" stroke="currentColor" strokeWidth="1.5"/>
      <path d="M-29-198L-32-283Q-32-309-17-315M-22-212L-24-263" stroke="var(--ivory)" strokeLinecap="round"/>
      <rect x="-45" y="-197" width="90" height="23" rx="6" fill="var(--ivory)"/>
      <path d="M-43-182H44M-40-175H40" strokeWidth="5"/>
    </g>
  </svg>
}
