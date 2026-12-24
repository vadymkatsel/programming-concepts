import * as Tabs from '@radix-ui/react-tabs';
import { Children, isValidElement, type ReactNode } from 'react';

export interface TabItemData {
  id: string;
  label: string;
  content: ReactNode;
}

export interface TabSetProps {
  children: ReactNode;
}

export function TabSet({ children }: TabSetProps) {
  const tabs: TabItemData[] = [];

  Children.forEach(children, (child, index) => {
    if (!isValidElement(child)) return;
    const props = child.props as Record<string, unknown>;
    const label =
      (typeof props['data-label'] === 'string' && props['data-label']) ||
      (typeof props.label === 'string' && props.label) ||
      null;

    if (label !== null) {
      tabs.push({
        id: `tab-${index}`,
        label,
        content: props.children as ReactNode,
      });
    }
  });

  if (tabs.length === 0) {
    return <div className="course-tabset">{children}</div>;
  }

  return (
    <Tabs.Root className="course-tabset" defaultValue={tabs[0].id}>
      <Tabs.List className="course-tabset__list" aria-label="Code tabs">
        {tabs.map((tab) => (
          <Tabs.Trigger key={tab.id} value={tab.id} className="course-tabset__trigger">
            {tab.label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {tabs.map((tab) => (
        <Tabs.Content key={tab.id} value={tab.id} className="course-tabset__panel">
          {tab.content}
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}
