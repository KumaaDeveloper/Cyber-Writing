import Image from "next/image";

// Decorative cybersecurity frontispiece. Motion is handled by the stylesheet.
export function Ink() {
  return (
    <div className="ink cyber-art" aria-hidden="true">
      <div className="cyber-art-float">
        <Image
          className="cyber-art-image"
          src="/cyber-hero.webp"
          alt=""
          width={1000}
          height={1000}
          unoptimized
          loading="eager"
          fetchPriority="high"
          draggable={false}
        />
      </div>
      <span className="cyber-signal cyber-signal-one" />
      <span className="cyber-signal cyber-signal-two" />
      <span className="cyber-signal cyber-signal-three" />
    </div>
  );
}
