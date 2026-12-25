import { Icon } from './Icon';

export function CollectionChip({ name }: { name: string }) {
  return (
    <span className="chip">
      <Icon name="folder" style={{ width: '1em', height: '1em' }} />
      {name}
    </span>
  );
}
