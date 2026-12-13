import { useEffect, useState } from 'react';
import type { ComponentProps } from 'react';
import { useAssetUrl } from '../../useAssetUrl';

type Props = Omit<ComponentProps<'img'>, 'src'> & { src?: string | null };

/** <img>, который берёт файл из локального кэша ассетов, если он есть. */
export default function AssetImage({ src, onError, ...props }: Props) {
  const cached = useAssetUrl(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [cached]);

  const shown = !failed && cached ? cached : src || '';
  return (
    <img
      {...props}
      src={shown}
      onError={(event) => {
        // Не разрешённый scope или битый файл — возвращаемся к сетевому URL.
        if (!failed && cached && cached !== src) setFailed(true);
        onError?.(event);
      }}
    />
  );
}
