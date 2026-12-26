#!/usr/bin/env python3
"""Junta los ficheros del buscador GAIA (datos públicos del Registro de Productos Fitosanitarios del MAPA) en uno solo para Asesor.

Uso:  python3 -I gaia/empaquetar.py CARPETA_DATOS
Escribe gaia/registro-<fecha>-<huella>.txt y gaia/actual.json (qué fichero vale), y borra el paquete anterior.
Un solo fichero para que un móvil nunca mezcle datos de dos semanas distintas.
Formato: primera línea, JSON con [[nombre, bytes], …]; después, los ficheros seguidos.
"""
import hashlib, json, pathlib, sys

NOMBRES = ['meta.json', 'productos.json', 'usos.json'] + [f'detalle-{i:02d}.json' for i in range(32)]
datos, aqui = pathlib.Path(sys.argv[1]), pathlib.Path(__file__).resolve().parent

partes = []
for n in NOMBRES:
    b = json.dumps(json.loads((datos / n).read_text(encoding='utf-8')), ensure_ascii=False, separators=(',', ':')).encode()
    partes.append((n, b))
meta = json.loads(partes[0][1])
P, U = json.loads(partes[1][1]), json.loads(partes[2][1])
vig = sum(p['estado'] == 'Vigente' for p in P)
if len(P) != meta['recuentos']['productos'] or vig != meta['recuentos']['vigentes'] or len(U['usos']) != len(P) or vig < 1500:
    sys.exit('ERROR: los recuentos no cuadran; no se ha escrito nada')
if sum(len(json.loads(b)) for n, b in partes[3:]) != len(P):
    sys.exit('ERROR: faltan condiciones de algún producto; no se ha escrito nada')
todo = json.dumps([[n, len(b)] for n, b in partes]).encode() + b'\n' + b''.join(b for _, b in partes)
h = hashlib.sha256(todo).hexdigest()
nombre = f"registro-{meta['fecha']}-{h[:8]}.txt"
(aqui / nombre).write_bytes(todo)
(aqui / 'actual.json').write_text(json.dumps({'fichero': nombre, 'fecha': meta['fecha'], 'bytes': len(todo), 'sha256': h, 'vigentes': vig}, indent=1) + '\n', encoding='utf-8')
for f in aqui.glob('registro-*.txt'):
    if f.name != nombre:
        f.unlink()
print('PAQUETE OK', nombre, len(todo), 'bytes,', vig, 'vigentes')
