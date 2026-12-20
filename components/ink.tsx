"use client";
import Image from "next/image";
import { useState } from "react";

export function Ink() {
  const [ready, setReady] = useState(false);
  return (
    <div className="ink cyber-art painted-hero" aria-hidden="true">
      <div className="cyber-art-float">
        <Image
          className={"cyber-art-image" + (ready ? " paint-ready" : "")}
          src="/cyber-brush.webp"
          alt=""
          width={1120}
          height={896}
          onLoad={() => setReady(true)}
          unoptimized
          loading="eager"
          fetchPriority="high"
          draggable={false}
        />
      </div>
    </div>
  );
}
