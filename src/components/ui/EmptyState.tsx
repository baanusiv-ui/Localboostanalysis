interface EmptyStateProps {
  title: string;
  description: string;
}

export function EmptyState({ title, description }: EmptyStateProps) {
  return (
    <div className="rounded-xl border border-dashed border-paanagam-300 bg-white p-6 text-center">
      <p className="text-sm font-semibold text-stone-800">{title}</p>
      <p className="mt-1 text-xs text-stone-500">{description}</p>
    </div>
  );
}
