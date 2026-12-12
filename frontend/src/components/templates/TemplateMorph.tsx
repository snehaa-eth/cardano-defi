import { type ReactNode, ViewTransition } from "react";

/**
 * The template → form transition: a template card on /templates and the /create (or /payroll) header it opens share a
 * view-transition name, so on navigation the card morphs into the header (~450 ms). React's <ViewTransition> drives the
 * browser's View Transitions API inside Next's navigation transition (no config needed); where the API is missing the
 * navigation simply happens. `default="none"` keeps these from animating on any other transition, and reduced motion
 * turns the morph into an instant swap.
 */

const CLASS = "hf-tpl-morph";

/** The shared name for a template's card and the header it opens. */
export const morphName = (templateId: string) => `hf-tpl-${templateId}`;

const CSS = `
::view-transition-group(.${CLASS}) {
  animation-duration: 450ms;
  animation-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
}
::view-transition-image-pair(.${CLASS}) { animation-name: hf-tpl-morph-blur; animation-duration: 450ms; }
::view-transition-old(.${CLASS}), ::view-transition-new(.${CLASS}) { height: 100%; object-fit: cover; animation-duration: 450ms; }
@keyframes hf-tpl-morph-blur { 35% { filter: blur(2px); } }
@media (prefers-reduced-motion: reduce) {
  ::view-transition-group(.${CLASS}), ::view-transition-image-pair(.${CLASS}),
  ::view-transition-old(.${CLASS}), ::view-transition-new(.${CLASS}) { animation: none !important; }
}
`;

/** Wraps a card or header that takes part in the morph. Without a name it renders the children as they are. */
export function TemplateMorph({ name, children }: { name: string | null | undefined; children: ReactNode }) {
  if (!name) return <>{children}</>;
  return (
    <>
      <style href="hf-tpl-morph" precedence="default">
        {CSS}
      </style>
      <ViewTransition name={name} share={CLASS} default="none">
        {children}
      </ViewTransition>
    </>
  );
}
