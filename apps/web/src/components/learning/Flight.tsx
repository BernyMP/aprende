import { ApertureIcon, CodeXmlIcon, PercentIcon } from "lucide-react";

const icons = { camera: ApertureIcon, discount: PercentIcon, code: CodeXmlIcon };

export function ExampleArt({ subject }: { readonly subject: keyof typeof icons }) {
  const Icon = icons[subject];
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-primary/20 bg-spark-soft text-emphasis">
      <Icon aria-hidden className="size-4" strokeWidth={1.7} />
    </span>
  );
}
