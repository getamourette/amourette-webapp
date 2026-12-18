// The live signal at the threshold: a red seed with a slow single ping when the
// room is live; a dormant taupe breath when nothing is (closed / after leaving).
export function LiveDot({ dormant = false }: { dormant?: boolean }) {
  return (
    <span className={`entry-live${dormant ? " is-dormant" : ""}`} aria-hidden>
      <span className="entry-live-ring" />
      <span className="entry-live-seed" />
    </span>
  );
}
