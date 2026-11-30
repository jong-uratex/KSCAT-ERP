import { Info } from 'lucide-react';

interface ModuleHeaderProps {
  title: string;
  description: string;
}

export function ModuleHeader({ title, description }: ModuleHeaderProps) {
  return (
    <div>
      <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
        {title}
      </h1>
      <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">
        {description}
      </p>
    </div>
  );
}

interface FeatureGuideProps {
  title: string;
  description: string;
  className?: string;
}

export function FeatureGuide({ title, description, className = '' }: FeatureGuideProps) {
  return (
    <div
      className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/90 dark:bg-zinc-900/70 text-xs text-zinc-600 dark:text-zinc-300 ${className}`}
    >
      <Info className="w-4 h-4 text-orange-700 dark:text-orange-400 shrink-0 mt-0.5" />
      <p className="leading-relaxed">
        <span className="font-semibold text-zinc-900 dark:text-zinc-100">{title}</span>
        <span className="mx-1.5 text-zinc-300 dark:text-zinc-700" aria-hidden="true">
          —
        </span>
        <span>{description}</span>
      </p>
    </div>
  );
}
