// Иконка рив коина. Файл лежит в корневой папке assets рядом с large_logo.png.
import rivCoinIcon from '../../assets/riv_coin_beta.png';

interface Props {
  className?: string;
}

export default function RivCoinIcon({ className = 'w-5 h-5' }: Props) {
  return (
    <img
      src={rivCoinIcon}
      alt=""
      draggable={false}
      className={`pixel-img object-contain ${className}`}
    />
  );
}
