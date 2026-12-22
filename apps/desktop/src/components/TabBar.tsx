import type { LucideIcon } from "lucide-react";

export interface TabDefinition<K extends string> {
  key: K;
  label: string;
  icon: LucideIcon;
}

export function TabBar<K extends string>({
  tabs,
  active,
  onSelect,
  className,
  iconSize = 13,
}: {
  tabs: readonly TabDefinition<K>[];
  active: K;
  onSelect: (key: K) => void;
  className?: string;
  iconSize?: number;
}) {
  return (
    <nav className={`tabs ${className ?? ""}`}>
      {tabs.map(({ key, label, icon: Icon }) => (
        <button
          key={key}
          type="button"
          className={`tab ${active === key ? "tab-active" : ""}`}
          aria-current={active === key ? "page" : undefined}
          data-tour={`tab-${key}`}
          aria-label={label}
          title={label}
          onClick={() => onSelect(key)}
        >
          <Icon size={iconSize} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
