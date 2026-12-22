# Store Availability Intelligence

Dashboard de disponibilidad de tiendas con un asistente que responde preguntas sobre los mismos datos. Prueba técnica Rappi Engineering 2026, *AI-Powered Dashboard*.

- **Dashboard:** indicadores, evolución frente a lo típico, variación, distribución, mapa por día y hora, periodos atípicos y tabla con búsqueda, orden y paginación. Todo responde a los mismos filtros.
- **Asistente:** el modelo de lenguaje entiende la pregunta y elige qué calcular; el código calcula; el modelo redacta. Cada respuesta permite ver el cálculo.

## Qué dicen los datos

| Hallazgo | Detalle |
|---|---|
| Los 201 CSV son **una sola serie** | Ventanas de hasta una hora de la métrica `synthetic_monitoring_visible_stores`, serie `NOW`, con una lectura cada 10 s |
| Cobertura | Del 1 feb 2026, 06:11:20 al 11 feb 2026, 15:00:00, hora de Colombia |
| Hay un ciclo diario muy marcado | Casi 0 a las 6:00, máximo entre las 14:00 y las 17:00, y descenso por la noche |
| No hay tendencia lineal clara | +1,1 % diario con R² de 0,13, comparando las mismas horas de cada día |
| Caída más brusca | 10 feb, 15:25 a 16:40: hasta 69 % por debajo de lo típico |
| Desvío más largo | 2 feb, 10:25 a 24:00: 24 % por debajo de lo típico en promedio |

**Cuidado con la variación total.** Del primer registro (37, a las 06:11) al último (5.630.566, a las 15:00) hay +15.217.646 %. El cálculo es correcto, pero compara la madrugada con la tarde. A la misma hora, 15:00 contra 15:00, el cambio es de **+11,8 %**. El dashboard muestra los dos.

## Instalación

Requiere Node.js 20.9 o superior.

```bash
npm install
cp .env.example .env.local   # opcional: agrega una clave para activar la IA
npm run dev                  # http://localhost:3000
```

| Comando | Qué hace |
|---|---|
| `npm run dev` | Desarrollo |
| `npm run build` y `npm start` | Compila y ejecuta en modo producción |
| `npm test` | Pruebas de datos, cálculos y chatbot |
| `npm run typecheck` | Revisión de tipos |
| `npm run data` | Regenera el JSON consolidado a partir de los CSV |

El JSON consolidado ya está en el repositorio, así que la app funciona sin los CSV. Para regenerarlo, descomprime el ZIP de la prueba en `data/raw/` y ejecuta `npm run data`. Los CSV originales están en `.gitignore`.

## Variables de entorno

Basta con una clave. Sin ninguna, el asistente funciona en modo sin IA y lo indica en pantalla.

| Variable | Uso |
|---|---|
| `GEMINI_API_KEY` | Proveedor principal. Se crea en https://aistudio.google.com/apikey |
| `GEMINI_MODEL` | Opcional. Modelos en orden de preferencia, separados por coma |
| `GROQ_API_KEY` | Respaldo opcional. Se crea en https://console.groq.com/keys |
| `GROQ_MODEL` | Opcional |

Las claves solo se leen en el servidor. No uses el prefijo `NEXT_PUBLIC_`.

## Despliegue en Vercel

1. Sube el proyecto a GitHub.
2. En https://vercel.com/new importa el repositorio. Vercel reconoce Next.js; no hay que cambiar la configuración.
3. En **Environment Variables** agrega `GEMINI_API_KEY`.
4. Pulsa **Deploy**.
5. Abre `/api/chat` en la URL publicada: debe responder `"ai": true`. Luego haz una pregunta y abre **Ver cálculo**: debe decir «redactado con IA».

Si agregas o cambias una variable después, hay que volver a desplegar.

## Arquitectura

```
CSV (201) ──> scripts/build-data.mjs ──> public/data/availability.json
                                              │
                         ┌────────────────────┴────────────────────┐
                    Navegador                                  Servidor
                components/ (React)                         app/api/chat
                         │                                         │
                         └───────> lib/analytics.ts <── lib/tools.ts
                                   (único lugar donde se calcula)
```

```
app/            Página y ruta de API del chat
components/     Filtros, indicadores, gráficos, mapa, tabla y panel del chat
lib/
  analytics.ts  Selección, resumen, intervalos, nivel típico, atípicos, tendencia
  tools.ts      Funciones que puede llamar el asistente
  chat/         llm.ts (modelo), rules.ts (modo sin IA), grounding.ts (control de cifras), answer.ts (orquesta)
scripts/        Consolidación de los CSV
tests/          Pruebas
```

| Decisión | Motivo |
|---|---|
| Sin base de datos | Son 67.141 lecturas fijas: 518 KB de JSON, unos 228 KB comprimidos. Caben en el navegador y los filtros responden sin ir al servidor |
| Una sola librería de cálculo | El dashboard y el chat ejecutan el mismo código, así que sus cifras coinciden |
| `fetch` en lugar de SDK | Gemini y Groq aceptan el formato de OpenAI. Cambiar de proveedor es cambiar una variable |
| Sin shadcn/ui | Bastan controles nativos y pocos componentes propios. Menos dependencias |

Dependencias de producción: Next.js, React, Recharts y la fuente Onest. De desarrollo: TypeScript, Tailwind CSS y Vitest.

## Procesamiento de datos

1. **Formato.** Cada CSV tiene una fila y una columna por instante. Se convierte en pares instante y valor.
2. **Validación.** El proceso se detiene si cambian las columnas, la zona horaria, la métrica o la serie, o si hay valores inválidos.
3. **Duplicados.** Los archivos se solapan y 4 están repetidos por completo. De 69.128 lecturas, 1.987 son repetidas y quedan 67.141.
4. **Conflictos.** Si dos archivos dieran valores distintos para un mismo instante, el proceso fallaría. No hay ninguno, y tampoco nulos.
5. **Huecos.** No se rellenan. Son 17: las 10 madrugadas (aproximadamente de 00:06 a 06:11) y 7 más cortos. El gráfico se corta y la variación no se calcula a través de ellos.

**Nivel típico.** Para cada tramo de 5 minutos, la mediana de los *otros* días a la misma hora. Un periodo es atípico si se aleja 20 % o más durante al menos 10 minutos. Se excluyen los niveles típicos menores a 500.000, donde un porcentaje no dice mucho, y los minutos posteriores a la medianoche, cuando la serie cae a casi 0 todos los días. Son umbrales elegidos para estos datos y están al inicio de `lib/analytics.ts`.

**Filtros.** Los indicadores siempre usan las lecturas originales del rango de fechas y horas. El intervalo cambia los gráficos de evolución y variación, y la tabla. La búsqueda actúa solo sobre la tabla: filtrar los indicadores por un texto como «baja» daría promedios sin sentido.

## Integración de IA

1. El navegador envía la pregunta, los últimos mensajes y los filtros activos.
2. El modelo recibe ocho funciones (`resumen_periodo`, `valor_en_momento`, `comparar_periodos`, `tendencia`, `mayores_cambios`, `episodios_atipicos`, `patron_horario`, `calidad_datos`) y decide cuáles llamar y con qué fechas.
3. El servidor las ejecuta sobre los datos y le devuelve los resultados.
4. El modelo redacta la respuesta.
5. **Control de cifras:** se extraen los números de la respuesta y se comparan con los resultados. Si alguno no aparece, se descarta el texto y se muestra el cálculo directo.
6. Si el proveedor falla o llega a su límite, se intenta el siguiente. Si no queda ninguno, responde el modo sin IA y lo avisa.

| | Con IA | Sin IA |
|---|---|---|
| Entiende la pregunta | Modelo de lenguaje | Reglas para español: palabras clave, fechas y horas |
| Calcula | Las mismas funciones | Las mismas funciones |
| Redacta | Modelo de lenguaje | Plantillas |
| Límite | Cuota del proveedor | Preguntas fuera de los temas previstos |

El control de cifras revisa que el número exista en los resultados, no que esté bien interpretado. Por eso cada respuesta muestra su cálculo.

## Pruebas

`npm test` comprueba, entre otras cosas, que cada celda de los 201 CSV esté en el resultado con el mismo valor (se omite si no están los CSV), que los indicadores coincidan con un cálculo hecho aparte en Python, que el chat y los indicadores den la misma cifra con filtros activos, las preguntas de ejemplo del enunciado, las de seguimiento, y el ciclo de llamadas a funciones contra un servidor simulado.

El servidor simulado prueba el protocolo, no la calidad de un modelo real.

## Limitaciones

- Es una sola métrica agregada. No hay tiendas individuales, ciudades, países ni causas.
- Los archivos no explican qué cuenta la métrica ni qué significa `NOW`. Los valores se tratan como el nivel de la métrica, no como un censo de tiendas.
- Once días no alcanzan para separar el efecto del día de la semana. Lo típico mezcla días hábiles y fines de semana.
- Los datos son históricos y no se actualizan solos.
- La ruta del chat no tiene límite de uso por usuario. En producción haría falta.
- En el nivel gratuito de Gemini, Google puede usar el contenido enviado para mejorar sus productos.
