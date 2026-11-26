import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium outline-none transition-colors disabled:pointer-events-none disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-ring/50',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:opacity-90',
        outline: 'border border-input bg-transparent text-foreground hover:bg-accent',
        ghost: 'text-ash hover:bg-accent hover:text-foreground',
        secondary: 'bg-secondary text-secondary-foreground hover:opacity-90',
        link: 'text-indigo underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-4 py-2',
        // 40px touch targets on coarse screens (ux rework): padding grows, not
        // the label size — desktop keeps the dense 32px row look.
        sm: 'h-8 px-3 text-xs max-md:min-h-10 max-md:min-w-10',
        lg: 'h-10 px-6',
        icon: 'size-9',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>;

export function Button({ className, variant, size, ...props }: ButtonProps) {
  return <button className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export { buttonVariants };
