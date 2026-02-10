import { cn } from '@/lib/utils'

/** Tables stay tables from 768px up; below that each row stacks into a card via the `data-label` on cells. */
export function Table({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('overflow-x-auto rounded-lg border border-line bg-surface', className)}>
      <table className="w-full text-left text-sm [&_td]:px-4 [&_td]:py-2.5 [&_th]:px-4 [&_th]:py-2.5 max-md:[&_thead]:sr-only max-md:[&_tr]:block max-md:[&_tr]:border-b max-md:[&_tr]:border-line max-md:[&_td]:flex max-md:[&_td]:justify-between max-md:[&_td]:gap-4 max-md:[&_td]:py-1.5 max-md:[&_td]:before:content-[attr(data-label)] max-md:[&_td]:before:text-ink-2">
        {children}
      </table>
    </div>
  )
}
export const THead = ({ children }: { children: React.ReactNode }) => <thead className="border-b border-line bg-surface-2/60 text-xs font-medium text-ink-2"><tr>{children}</tr></thead>
export const Th = ({ children, className }: { children?: React.ReactNode; className?: string }) => <th scope="col" className={cn('font-medium', className)}>{children}</th>
export const Tr = ({ children, className }: { children: React.ReactNode; className?: string }) => <tr className={cn('border-b border-line last:border-0 hover:bg-surface-2/40', className)}>{children}</tr>
export const Td = ({ children, label, className }: { children?: React.ReactNode; label?: string; className?: string }) => <td data-label={label} className={cn('align-middle', className)}>{children}</td>
