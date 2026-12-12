/** Keep the grabbed row under the pointer while React moves its placeholder. */
export function columnDragPreview(source: HTMLElement | null, x: number, y: number) {
  if (!source) return { move: (...coordinates: [number, number]) => { void coordinates; }, cleanup: () => {} };
  const bounds = source.getBoundingClientRect();
  const preview = source.cloneNode(true) as HTMLElement;
  preview.removeAttribute("data-column-settings");
  preview.removeAttribute("data-column-never-visible");
  for (const element of [preview, ...preview.querySelectorAll<HTMLElement>("[id]")]) element.removeAttribute("id");
  preview.dataset.columnDragPreview = "true";
  preview.setAttribute("aria-hidden", "true");
  preview.inert = true;
  Object.assign(preview.style, {
    position: "fixed", left: `${bounds.left}px`, top: `${bounds.top}px`,
    width: `${bounds.width}px`, height: `${bounds.height}px`, margin: "0",
    zIndex: "1000", pointerEvents: "none", willChange: "transform",
    background: "hsl(var(--background))", border: "1px solid hsl(var(--accent))",
    boxShadow: "0 6px 20px hsl(var(--foreground) / .18)",
  });
  document.body.append(preview);
  source.dataset.columnDragSource = "true";
  return {
    move: (nextX: number, nextY: number) => { preview.style.transform = `translate3d(${nextX - x}px, ${nextY - y}px, 0)`; },
    cleanup: () => { preview.remove(); delete source.dataset.columnDragSource; },
  };
}
