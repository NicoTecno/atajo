const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(title: string, tone: 'route' | 'works' | 'stop', body: string): string {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escape(title)} · Atajo</title>
<link rel="stylesheet" href="/_/pages.css">
</head>
<body class="${tone}">
<main>
${body}
<p class="home"><a href="/">Crear un enlace en Atajo</a></p>
</main>
</body>
</html>`;
}

export function passwordPage(slug: string, referrer: string, error?: string): string {
  return page(
    'Enlace protegido',
    'route',
    `<h1>Este enlace pide contraseña</h1>
<p>Escríbela para continuar hacia el destino de <strong>/${escape(slug)}</strong>.</p>
<form method="post" action="/${escape(slug)}">
  <input type="hidden" name="ref" value="${escape(referrer)}">
  <label for="password">Contraseña</label>
  <input id="password" name="password" type="password" required maxlength="128" autocomplete="off" autofocus
    ${error ? 'aria-invalid="true" aria-describedby="error"' : ''}>
  ${error ? `<p class="error" id="error" role="alert">${escape(error)}</p>` : ''}
  <button type="submit">Abrir enlace</button>
</form>`,
  );
}

export function messagePage(title: string, detail: string, tone: 'works' | 'stop'): string {
  return page(title, tone, `<h1>${escape(title)}</h1>\n<p>${escape(detail)}</p>`);
}
