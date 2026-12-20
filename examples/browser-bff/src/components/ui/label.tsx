import { cn } from '~/lib/utils';
import { Field } from '@base-ui-components/react/field';

export const Label = ({ className, ...props }: React.ComponentProps<typeof Field.Label>) => {
  return (
    <Field.Label
      data-slot="label"
      className={cn(
        'flex items-center gap-2 text-sm leading-none font-medium select-none',
        'group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50',
        className,
      )}
      {...props}
    />
  );
};

export { Field };
