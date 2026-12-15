import { Menu } from '@base-ui/react/menu';
import { MoreHorizontal } from 'lucide-react';
import { Button } from './button.jsx';
import { cn } from '@/lib/utils';

/** Shared, keyboard-accessible row menu. The portal avoids table scroll clipping. */
export function ActionMenu({ label, items, testId, side = 'bottom', icon: Icon = MoreHorizontal, iconOnly = false, triggerVariant = 'outline', triggerSize, children, triggerClassName }) {
  if (!items.length) return null;

  return (
    <Menu.Root>
      {children ? (
        <Menu.Trigger type="button" data-control-radius-exempt className={triggerClassName}>
          {children}
        </Menu.Trigger>
      ) : (
        <Menu.Trigger render={<Button type="button" variant={triggerVariant}
          size={triggerSize ?? (iconOnly ? 'icon' : 'xs')} className={triggerClassName}
          aria-label={iconOnly ? label : undefined} data-testid={testId} />}>
          <Icon aria-hidden="true" />{!iconOnly && label}
        </Menu.Trigger>
      )}
      <Menu.Portal>
        <Menu.Positioner side={side} align={iconOnly ? 'start' : 'end'} sideOffset={6} className="z-50">
          <Menu.Popup className="min-w-48 w-max max-w-[min(21rem,calc(100vw-2rem))] rounded-[var(--dialog-radius)] border border-[var(--border-subtle)] bg-popover p-1.5 text-popover-foreground shadow-[var(--shadow-overlay)] outline-none">
            {items.map(({ icon: ItemIcon, ...item }) => (
              <Menu.Item
                key={item.label}
                data-testid={item.testId}
                disabled={item.disabled}
                onClick={item.onSelect}
                className={cn(
                  'flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-[var(--item-radius)] px-3 py-2 text-left text-sm outline-none data-[highlighted]:bg-[var(--control-surface)] data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50',
                  item.destructive && 'text-destructive'
                )}
              >
                {ItemIcon && <ItemIcon aria-hidden="true" className="size-4 shrink-0" />}
                <span className="min-w-0"><span className="block">{item.label}</span>{item.description && <span className="block text-xs font-normal text-muted-foreground">{item.description}</span>}</span>
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
