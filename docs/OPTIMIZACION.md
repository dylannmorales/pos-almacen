# Caso: el reporte del día leía todas las ventas

**Resumen.** Con 300.000 ventas, las cinco consultas que dibujan la sección Reportes sumaban 347 ms. Ahora suman 6 ms, **55 veces menos**, sin agregar ningún índice: el que hacía falta ya existía, pero la consulta estaba escrita de una forma que impedía usarlo.

## El problema

La demo tiene poco más de cien ventas y ahí todo es instantáneo. Para ver qué pasa en un almacén con años de uso, cargué 1.000 días con 300 ventas cada uno: 300.000 ventas, 900.000 líneas y 3.000 notas de crédito.

El reporte de **un** día se demoraba lo mismo que recorrer las ventas de **todos** los días. `EXPLAIN ANALYZE` del resumen (recortado):

```
Finalize Aggregate (actual time=77.879..83.749 rows=1 loops=1)
  Buffers: shared hit=4454
  ->  Parallel Seq Scan on ventas v (actual time=57.770..64.388 rows=100 loops=3)
        Filter: ((estado = 'emitida') AND (((creado_en AT TIME ZONE 'America/Santiago'))::date = '2026-06-19'::date))
        Rows Removed by Filter: 99900
Execution Time: 83.803 ms
```

`Seq Scan` con `Rows Removed by Filter: 99900` en cada uno de los 3 procesos: leyó 300.000 ventas para quedarse con 300. Y crece con el tiempo: cada día de ventas hace más lento el reporte de todos los demás días.

## La causa

Ya había un índice sobre `ventas (creado_en)`. Pero la consulta no preguntaba por `creado_en`, sino por el resultado de convertirla:

```sql
WHERE (creado_en AT TIME ZONE 'America/Santiago')::date = $1
```

El índice está ordenado por `creado_en`, no por esa expresión, así que PostgreSQL tiene que convertir la fecha de cada venta para saber si calza.

## Las opciones

**A. Preguntar por un rango.** El día en Chile empieza y termina en dos instantes conocidos. Se convierten esos dos, una vez, y la columna queda sola:

```sql
WHERE creado_en >= ($1::date::timestamp AT TIME ZONE 'America/Santiago')
  AND creado_en <  (($1::date + 1)::timestamp AT TIME ZONE 'America/Santiago')
```

**B. Un índice nuevo** sobre la expresión, sin tocar la consulta:

```sql
CREATE INDEX ventas_dia ON ventas (((creado_en AT TIME ZONE 'America/Santiago')::date));
```

## Los resultados

| Consulta | Antes | A. Rango | B. Índice nuevo | Páginas leídas antes | Páginas leídas con A |
| --- | --- | --- | --- | --- | --- |
| Resumen | 63,8 ms | 0,4 ms | 0,4 ms | 4.454 | 13 |
| Medios de pago | 71,3 ms | 0,5 ms | 0,4 ms | 4.528 | 13 |
| Más vendidos | 71,5 ms | 2,5 ms | 2,0 ms | 5.777 | 1.244 |
| Ventas por hora | 73,2 ms | 0,7 ms | 0,6 ms | 4.526 | 13 |
| Boletas del día | 67,2 ms | 2,2 ms | 1,8 ms | 5.610 | 955 |
| **Total** | **347,0 ms** | **6,3 ms** | **5,3 ms** | **24.895** | **2.238** |

El mismo resumen, después (recortado):

```
Aggregate (actual time=0.180..0.181 rows=1 loops=1)
  Buffers: shared hit=13
  ->  Index Scan using ventas_fecha on ventas v (actual time=0.011..0.091 rows=300 loops=1)
        Index Cond: ((creado_en >= '2026-06-19 04:00:00+00') AND (creado_en < '2026-06-20 04:00:00+00'))
  ->  Index Scan using notas_credito_fecha on notas_credito n (actual time=0.008..0.009 rows=3 loops=1)
Execution Time: 0.201 ms
```

## La decisión

**Elegí A.** B es 1 ms más rápida en total, algo que nadie nota, y a cambio hay que actualizar un índice más en cada venta y guardar 2 MB. A aprovecha lo que ya estaba.

El riesgo de A es el cambio de hora: en Chile hay un día de 23 horas y otro de 25. [Una prueba](../apps/server/test/dia.test.ts) compara las dos formas cada media hora durante un año completo y dan lo mismo. Otra revisa con `EXPLAIN` que los reportes puedan usar el índice, para que el problema no vuelva sin que nadie lo note.

### El índice que no agregué

La bitácora filtrada por una acción poco frecuente (`/api/bitacora?accion=cuenta_bloqueada`) también recorre toda la tabla: 24 ms con 303.000 registros, y 0,1 ms con un índice `(accion, creado_en, id)`. No lo agregué. La pantalla no usa ese filtro, 24 ms no molestan a nadie, y el índice ocupa 12 MB y se actualizaría en cada venta. Si algún día la pantalla permite filtrar la bitácora, este es el índice.

## Cómo repetirlo

```bash
npm run caso:optimizacion
```

Carga los datos, mide las tres variantes e imprime la tabla y los planes. Usa PostgreSQL integrado en memoria, sin instalar nada, con 90.000 ventas. Para repetir los números de arriba, con 300.000 ventas en un PostgreSQL instalado:

```bash
BENCH_DATABASE_URL=postgres://pos:pos@localhost:5432/pos_bench npm run caso:optimizacion
```

El script borra la base que usa, por eso solo acepta una cuyo nombre termine en `_bench`.

**Condiciones.** PostgreSQL 16.16 con su configuración por defecto, en una máquina Linux de 4 núcleos a 2,1 GHz. Cada tiempo es la mediana de 21 repeticiones (planificación más ejecución) con los datos ya en memoria; con un disco lento la diferencia debería ser mayor (no lo medí), porque antes se leían 11 veces más páginas. Los planes son de una ejecución aparte, por eso su tiempo no es idéntico al de la tabla. El caso de la bitácora se midió una vez, a mano. Los tiempos cambian en cada PC; lo que se mantiene es la proporción y el número de páginas.
