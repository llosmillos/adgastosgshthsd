# ControlGastos-Admin-main

Panel admin separado para gestionar el repo público de gastos.

## Qué hace
- Carga `expenses.json` desde el repo público
- Permite agregar varios registros en borrador
- Edita, duplica y elimina registros
- Sube facturas a `receipts/`
- Guarda todos los cambios en un solo toque
- Cierra sesión por inactividad a los 10 minutos
- No guarda el token GitHub en el navegador

## Permisos del token
Usa un Fine-Grained Personal Access Token con acceso al repo público y permiso:
- **Contents: Read and Write**

## Estructura esperada del repo público
- `index.html`
- `style.css`
- `script.js`
- `expenses.json`
- `receipts/` (se crea sola al subir la primera imagen)
