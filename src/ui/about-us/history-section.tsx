import { BadgeCheck, Eye, type LucideIcon } from "lucide-react";
import { aboutUsContent } from "./content";

// "Nossa história", in day: the three paragraphs, and beside them, or under
// them on a narrow window, the mission and the vision (C7.1).
export function HistorySection() {
  const { history, mission, vision } = aboutUsContent;
  const [opening, ...paragraphs] = history.paragraphs;

  return (
    // It takes the focus when the hero's link is followed (SectionLink), and the
    // keyboard does not stop at it, so it shows no outline, except in forced
    // colors, where the focus alone brings it.
    <section
      id={history.id}
      tabIndex={-1}
      aria-labelledby={`${history.id}-titulo`}
      className="border-b border-border bg-background py-16 text-foreground focus:outline-hidden"
    >
      <div className="mx-auto grid max-w-content items-start gap-12 px-5 md:px-8 lg:grid-cols-12 xl:px-12">
        <div className="flex flex-col gap-6 lg:col-span-7">
          <div className="flex flex-col gap-2">
            <p className="flex items-center gap-2 text-label-caps text-primary uppercase">
              <span aria-hidden className="size-1.5 rounded-full bg-primary" />
              {history.kicker}
            </p>
            <h2
              id={`${history.id}-titulo`}
              className="text-headline-xl-mobile md:text-headline-xl"
            >
              {history.title}
            </h2>
          </div>
          <div className="flex flex-col gap-4 text-body-md text-muted-foreground sm:text-body-xl">
            <p className="font-medium text-foreground">{opening}</p>
            {paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-6 lg:col-span-5 lg:pt-2">
          <Statement {...mission} icon={BadgeCheck} />
          <Statement {...vision} icon={Eye} />
        </div>
      </div>
    </section>
  );
}

// The mission or the vision, on a card.
function Statement({
  kicker,
  title,
  text,
  icon: Icon,
}: {
  kicker: string;
  title: string;
  text: string;
  icon: LucideIcon;
}) {
  return (
    <div className="rounded-xl border border-border bg-muted p-8 hover:bg-card hover:shadow-card-hover motion-safe:transition motion-safe:duration-150 motion-safe:hover:-translate-y-0.75">
      <div className="mb-4 grid size-12 place-items-center rounded-lg border border-border bg-background text-primary">
        <Icon className="size-6" />
      </div>
      <p className="mb-1 text-label-caps text-muted-foreground uppercase">
        {kicker}
      </p>
      <h3 className="mb-2 text-headline-md">{title}</h3>
      <p className="text-body-md text-muted-foreground">{text}</p>
    </div>
  );
}
