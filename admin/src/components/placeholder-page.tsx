import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "./page-header";

/** Placeholder for modules scheduled in later phases (A3–A14). */
export function PlaceholderPage({
  title,
  phase,
  description,
  planned,
}: {
  title: string;
  phase: string;
  description: string;
  planned: string[];
}) {
  return (
    <div>
      <PageHeader title={title} description={description} />
      <Card className="border-dashed">
        <CardContent className="py-10">
          <div className="text-sm font-medium text-muted-foreground">
            Scheduled in <span className="font-mono text-foreground">{phase}</span> — backend module pending (Codex).
          </div>
          <ul className="mt-4 list-inside list-disc space-y-1 text-sm text-muted-foreground">
            {planned.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
