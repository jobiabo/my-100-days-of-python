import { useId } from 'react';
import { IconButton } from './Buttons';
import { Icon } from './Icon';

interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export function SearchBar({ value, onChange, placeholder = 'Search your library' }: SearchBarProps) {
  const id = useId();
  return (
    <div className="search" role="search">
      <label htmlFor={id} className="sr-only">
        Search your library
      </label>
      <Icon name="search" className="search__icon" />
      <input
        id={id}
        type="search"
        className="search__input"
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) {
            e.preventDefault();
            onChange('');
          }
        }}
      />
      {value && <IconButton icon="x" label="Clear search" className="search__clear" onClick={() => onChange('')} />}
    </div>
  );
}
