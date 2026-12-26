import type { LinkInfo } from '../../../shared/types.ts';

/** El color sigue el código de la señalización: azul permanente, amarillo provisional, rojo cerrado. */
export function Plate({ link }: { link: LinkInfo }) {
  const [tone, text] =
    link.status === 'expired'
      ? ['stop', 'Caducado']
      : link.expiresAt !== null
        ? ['works', 'Temporal']
        : ['route', 'Permanente'];
  return (
    <span className="plates">
      <span className={`plate ${tone}`}>{text}</span>
      {link.hasPassword && <span className="plate outline">Con contraseña</span>}
    </span>
  );
}
