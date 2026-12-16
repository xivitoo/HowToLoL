# HowToLoL — by XivIoT

> **Asistente nativo y ultraligero para League of Legends**: counter-picks inteligentes, builds adaptativas en tiempo real, automatización de runas y hechizos, overlay dentro de la partida con temporizadores de objetivos y análisis de historial. **100 % independiente y sin Overwolf.**

![Plataforma](https://img.shields.io/badge/Plataforma-Windows%2010%2F11-0078D6?logo=windows&logoColor=white)
![Stack](https://img.shields.io/badge/Tauri%202-Rust%20%2B%20React%20%2B%20TypeScript-FFC131?logo=tauri&logoColor=black)
![Idiomas](https://img.shields.io/badge/Idiomas-Espa%C3%B1ol%20%7C%20English-2ea44f)
![Licencia](https://img.shields.io/badge/Licencia-MIT-lightgrey)

---

## ¿Por qué usar HowToLoL? (Ventajas principales)

La mayoría de asistentes de League of Legends dependen de plataformas de terceros pesadas llenas de publicidad, procesos en segundo plano y alto consumo de memoria. **HowToLoL** está diseñado desde cero como una aplicación de escritorio nativa con **Tauri 2 (Rust)** y **React**:

* **Cero Overwolf y cero bloatware:** No instala servicios residentes ni ejecutables ocultos. Cuando cierras la app, no queda nada corriendo en segundo plano.
* **Consumo mínimo de RAM y CPU:** El motor en Rust gestiona la conexión local con el cliente de LoL y la ventana del overlay comparte únicamente los datos ya resueltos de la partida activa sin duplicar la base de datos en memoria.
* **Funciona sin conexión (Offline-first):** Descarga una vez los datos de campeones, objetos, runas e iconos en local y consulta cualquier build o estadística incluso sin internet.
* **Builds verdaderamente adaptativas en vivo:** No se limita a mostrarte una página estática; recalcula tus objetos en mitad de la partida según los ítems que compran los enemigos, su perfil de daño (AP/AD/tanque), el estado del marcador y los componentes que tú mismo compres en tienda.
* **Meta de High-Elo actualizado automáticamente:** Sincroniza estadísticas de partidas de alto nivel cada 24 horas en segundo plano sin tener que volver a descargar los iconos del juego.
* **Aprende de tu propio estilo de juego:** Combina los datos globales del parche con tu historial personal guardado en local para priorizar campeones y objetos con los que mejor rindes.
* **Privacidad total y multi-cuenta:** Todos tus datos, ajustes e historial se almacenan únicamente en tu equipo, separados automáticamente por cada cuenta de Riot con la que inicies sesión.

---

## Idiomas disponibles

HowToLoL es completamente bilingüe tanto en su interfaz como en todos los textos oficiales de campeones, habilidades, objetos, runas y hechizos de invocador (sincronizados con Riot Data Dragon):

| Idioma | Código | Cobertura |
| :--- | :---: | :--- |
| **Español** | `es` | Interfaz completa, nombres/descripciones de juego e instalador |
| **English** | `en` | Interfaz completa, nombres/descripciones de juego e instalador |

Puedes cambiar de idioma en cualquier momento desde **Ajustes → General** con efecto inmediato y sin reiniciar la aplicación.

---

## Funcionalidades al detalle

### 1. Selección de Campeones (Draft y ARAM)
Al entrar en sala de selección, HowToLoL detecta automáticamente la cola (Clasificatorias Solo/Dúo, Flexible, Normales, Clash o **ARAM**) y te asiste durante toda la fase:

* **Recomendaciones de Counter-Pick y Sinergia:** Analiza los picks enemigos ya revelados, tu *Champion Pool* por línea, la composición de tu equipo y tus reglas personalizadas de counters.
* **Análisis de Composición de Equipo:** Evalúa en tiempo real el equilibrio de daño físico/mágico, iniciación, control de masas (CC), línea frontal y te alerta si falta algún rol clave en el equipo.
* **Automatización de Sala (opcional):**
  * **Aceptar cola automáticamente** al encontrar partida.
  * **Preselección automática de Pick y Ban** según tus campeones favoritos configurados para cada rol.
  * **Importación automática de Runas y Hechizos de Invocador** directamente al cliente de League of Legends al fijar campeón, respetando tu preferencia de **Destello en D o en F**.

---

### 2. Vista de Partida en Vivo y Conjuntos de Objetos
Durante la pantalla de carga y el transcurso de la partida, la pestaña **Partida** ofrece un panel táctico completo:

* **Ruta de Compra Dinámica:** Muestra objetos iniciales, botas recomendadas (detectando incluso las *Botas mágicas* antes de completarse), objetos principales y situacionales con explicación del porqué de cada recomendación.
* **Adaptación a Compras Fuera de Build:** Si decides comprar un objeto legendario o componente distinto al sugerido, el algoritmo reorganiza la build restante al instante y recalcula el oro que te falta para el siguiente pico de poder.
* **Sincronización con la Tienda del Juego:** Exporta e inyecta automáticamente la build adaptada como un **Conjunto de Objetos (Item Set)** dentro de la tienda oficial de League of Legends al iniciar la partida o al cambiar de rival de línea.
* **Duelo de Línea y Escáner de Rivales:** Consulta el rango (SoloQ/Flex), nivel, KDA, CS/min, objetos y perfil de daño de tu rival directo y del resto del equipo enemigo.
* **Gráficas en Tiempo Real y Tarjeta Compartible:** Visualiza comparativas de equipo y genera una imagen lista para compartir con tu build, runas y orden de habilidades.

---

### 3. Widget / Overlay Dentro de la Partida
Una barra HUD flotante, transparente y discreta que aparece automáticamente al entrar en partida (requiere modo **Sin bordes** o **Ventana** en League of Legends) y se oculta sola al volver al cliente:

* **Siguiente Compra y Avisos de Oro:** Indica el próximo objeto o subcomponente que ya puedes permitirte con tu oro actual, acompañándolo de un pulso visual y un aviso sonoro opcional.
* **Progreso de Build y Siguiente Habilidad:** Muestra la tira completa de tus 6 objetos (marcando los ya comprados) y la habilidad (`Q`, `W`, `E`, `R`) que te toca subir al siguiente nivel.
* **Temporizadores Automáticos de Objetivos Neutrales:** Sincronizados con el reloj y los eventos de la partida:
  * **Dragón Elemental / Dragón Anciano:** aparición inicial al `5:00`, reaparición cada `5:00` (`6:00` para el Anciano) e indicador de color del alma.
  * **Larvas del Vacío:** aparición inicial al `6:30`.
  * **Heraldo de la Grieta:** aparición al `15:00`.
  * **Barón Nashor:** aparición al `20:00` y reaparición cada `6:00`.
  * Incluye aviso visual y sonoro **30 segundos antes** de cada aparición.
* **Rival de Línea y Control de Hechizos Enemigos:** Muestra los objetos actuales de tu oponente y botones interactivos para cronometrar sus hechizos de invocador con un clic, calculando automáticamente la reducción de enfriamiento por **Botas Jonias de la Lucidez (+10)**, **Teleportar Desatado al minuto 10:00** y un interruptor rápido para **Perspicacia Cósmica (+18)**.
* **Personalización en Vivo:** Atajo global para mostrar/ocultar (`Ctrl + Shift + H`), botón de arrastre para colocarlo en cualquier punto de la pantalla y control deslizante de escala (`60 %` a `140 %`).

---

### 4. Constructor de Builds (Theorycrafting)
Permite explorar cualquier campeón fuera de partida, seleccionar su rol (`TOP`, `JUNGLE`, `MIDDLE`, `BOTTOM`, `SUPPORT` o `ARAM`) y simular enfrentamientos contra cualquier rival para consultar:

* Orden completo de objetos y alternativas situacionales.
* Páginas de runas principales, secundarias y fragmentos.
* Prioridad y orden de subida de habilidades nivel a nivel.
* Consejos específicos del enfrentamiento y alertas de peligro.

---

### 5. Historial de Partidas, Estadísticas y Aprendizaje
HowToLoL sincroniza tus partidas recientes desde el cliente y registra cada partida jugada con la aplicación abierta:

* **Resumen de Rendimiento:** Winrate global, KDA medio, CS por minuto, daño por minuto, puntuación de visión y etiquetas de estilo de juego.
* **Estadísticas por Campeón:** Desglose detallado de victorias, derrotas y rendimiento con cada campeón utilizado.
* **Detalle de Partida y Gráfica de Oro:** Marcador completo de los 10 jugadores, builds finales, objetivos tomados y curva de diferencia de oro minuto a minuto.
* **Motor de Aprendizaje:** Utiliza tus resultados históricos para refinar las futuras recomendaciones de campeones y objetos.

---

### 6. Enciclopedia Offline de Campeones y Objetos
Consulta sin conexión la ficha completa de todos los campeones (estadísticas base y escalado por nivel, pasiva, habilidades `Q/W/E/R`, consejos y mejores/peores matchups) y de todos los objetos del juego (coste, receta, estadísticas y efectos pasivos/activos).

---

## Guía de Ajustes y Atajos

Desde la pestaña **Ajustes** puedes configurar cada comportamiento de la aplicación:

### General y Automatización
| Ajuste | Por defecto | Descripción |
| :--- | :---: | :--- |
| **Idioma** | `English` / `Español` | Cambia el idioma de la interfaz y de la base de datos local |
| **Carpeta de League of Legends** | *Detección automática* | Ruta manual de instalación de LoL en caso de tener varias instalaciones |
| **Siempre visible (Always on Top)** | Desactivado | Mantiene la ventana principal por encima de otras ventanas |
| **Destello en D** | Activado | Coloca Destello en `D` (o en `F` si se desactiva) al importar hechizos |
| **Abrir Draft automáticamente** | Activado | Cambia a la pestaña de Selección al entrar en sala |
| **Abrir Partida automáticamente** | Activado | Cambia a la pestaña de Partida en vivo al empezar a cargar |
| **Importar runas automáticamente** | Desactivado | Crea y selecciona la página de runas recomendada al fijar campeón |
| **Importar hechizos automáticamente** | Desactivado | Equipa los hechizos de invocador recomendados en selección |
| **Aceptar cola automáticamente** | Desactivado | Acepta la partida encontrada sin intervención manual |
| **Preseleccionar pick / ban** | Desactivado | Marca automáticamente tu campeón preferido o ban configurado para tu rol |

### Pool de Campeones y Counters
* **Champion Pool por rol:** Define los campeones que juegas en Top, Jungla, Mid, ADC y Support para priorizarlos en las recomendaciones.
* **Picks y Bans preferidos:** Asigna un campeón favorito y un ban predeterminado por cada posición.
* **Counters personalizados:** Añade tus propias respuestas contra campeones enemigos concretos para sobrescribir la lista curada.

### Widget dentro de la partida (Overlay)
| Ajuste | Por defecto | Descripción |
| :--- | :---: | :--- |
| **Mostrar el widget en partida** | Activado | Activa o desactiva el overlay dentro del juego |
| **Sonidos de aviso** | Activado | Reproduce avisos sonoros cuando te alcanza el oro para un ítem o va a salir un objetivo |
| **Opacidad** | `92 %` | Transparencia del HUD en partida (`40 %` – `100 %`) |
| **Tamaño** | `100 %` | Escala del widget (`60 %` – `140 %`), ajustable también desde el propio overlay |
| **Atajo mostrar/ocultar** | `Ctrl + Shift + H` | Combinación global de teclado para ocultar o mostrar el widget al instante |
| **Vista previa y posición** | — | Muestra el overlay en el escritorio para moverlo y redimensionarlo antes de jugar |

---

## Instalación y Requisitos

1. Descarga el último instalador (`.exe`) desde la sección **[Releases](https://github.com/xivitoo/howtolol/releases)**.
2. Ejecuta el asistente de instalación (disponible en **Español** e **Inglés**, instalación en modo usuario sin requerir permisos de administrador).
3. Abre **HowToLoL**: si existe una versión nueva del parche de League of Legends, la aplicación actualizará automáticamente la base de datos local.
4. *(Recomendado)* En los ajustes de vídeo de League of Legends, selecciona el modo de pantalla **Sin bordes (Borderless)** para visualizar el overlay encima del juego.

Las siguientes versiones se descargan e instalan automáticamente mediante el actualizador integrado desde GitHub Releases.

---

## Arquitectura y Stack Tecnológico

```text
HowToLoL/
├── src/                        # Frontend en React 19 + TypeScript
│   ├── app/                    # Arranque, navegación y puntos de entrada (ventana principal y overlay)
│   ├── core/                   # Lógica pura de dominio (sin dependencias de UI)
│   │   ├── data/               # Parseo y construcción de base de datos (Data Dragon + Meraki)
│   │   ├── engine/             # Motor de recomendaciones (builds, runas, counters, composición)
│   │   ├── lcu/                # Cliente HTTP/WebSocket para la API local de League of Legends
│   │   ├── live/               # Procesamiento de telemetría en partida (Live Client Data API)
│   │   └── matches/            # Compactación, almacenamiento y análisis de historial
│   ├── features/               # Módulos funcionales (Draft, LiveGame, Widget, History, Builds, Settings)
│   ├── platform/               # Adaptadores IPC hacia Tauri y persistencia local
│   └── lang/                   # Diccionarios de traducción (es.json, en.json)
├── src-tauri/                  # Backend nativo en Rust (Tauri 2)
│   └── src/
│       ├── commands/           # Comandos IPC, descarga paralela de iconos y gestión de archivos
│       ├── lcu/                # Conexión TLS local y escucha de eventos del cliente de Riot
│       └── window/             # Gestión de ventana transparente, click-through y seguimiento Win32
├── scripts/                    # Scripts de actualización de datos y scraping de meta builds
└── test/                       # Suite de tests unitarios con Vitest
```

---

## Desarrollo Local

### Requisitos previos
* **Node.js** 20 o superior
* **Rust** (toolchain estable `1.90+`) y **WebView2** (incluido en Windows 10/11)

### Comandos disponibles

```bash
# 1. Instalar dependencias
npm install

# 2. Descargar la base de datos inicial de campeones, objetos e iconos
npm run fetch-data

# 3. Iniciar la aplicación en modo desarrollo (Vite + Tauri)
npm run tauri dev

# 4. Verificar tipos TypeScript (app y tests)
npm run typecheck

# 5. Ejecutar toda la suite de tests unitarios
npm test

# 6. Compilar el ejecutable e instalador de producción (NSIS)
npm run tauri build
```

---

## Aviso Legal y Licencia

**HowToLoL** no está avalado por Riot Games ni refleja las opiniones o puntos de vista de Riot Games ni de ninguna persona oficialmente involucrada en la producción o gestión de propiedades de Riot Games. Riot Games y todas las propiedades asociadas son marcas comerciales o marcas registradas de Riot Games, Inc.

Distribuido bajo la licencia **MIT**. Desarrollado por **XivIoT**.