// Perfiles por área para el PDF (sección «2. Perfil de la posición»): un día de trabajo, con quién trabajas,
// cómo se mide el éxito, habilidades, lo que suele cansar y cómo lo cambia la IA. Nivel de entrada en México.
// Forma (spec «Perfiles por área»): PERFILES[areaKey] = { dia, equipo, exito, blandas: [{ n, d }], tecnicas: [{ n, d }], cansa, ia, refs: [refKey] }
// REFS[refKey] = { autor, anio, titulo, editorial?, url, consultado: 'AAAA-MM-DD' }; REFS_GENERALES se citan siempre en «Método».
// Referencias pendientes: solo entra una referencia que se abrió y dice lo que se le atribuye. Mientras no se verifiquen,
// REFS queda vacío, cada `refs` es [] y REFS_PENDIENTES es true. Los textos no atribuyen nada a ninguna fuente.
var PERFILES = {
  dat: {
    dia: 'Tu día suele empezar revisando que las cargas de datos de la noche hayan corrido bien y que los tableros muestren cifras que cuadren. Buena parte del tiempo se va en escribir consultas SQL, limpiar tablas que llegan con huecos o duplicados y preguntar a quien pidió un reporte qué decisión quiere tomar con él. Cuando algo se repite cada semana, buscas automatizarlo para no volver a hacerlo a mano.',
    equipo: 'Trabajas con áreas que no son técnicas, como finanzas, ventas o recursos humanos, que te piden números, y con el equipo de sistemas que administra las bases de donde los sacas. En un puesto junior suele haber alguien con más experiencia que revisa tus consultas y tus tableros.',
    exito: 'Se nota en que la gente confía en tus cifras y las usa para decidir, y en que los reportes llegan a tiempo sin rehacerse. También cuentan las horas de trabajo manual que quitaste al automatizar.',
    blandas: [
      { n: 'Curiosidad por el negocio', d: 'Un número solo sirve si entiendes qué pregunta responde.' },
      { n: 'Confidencialidad', d: 'Manejas datos de personas, ventas o salarios que no deben salir de donde están.' },
      { n: 'Atención al detalle', d: 'Un filtro mal puesto cambia una cifra que alguien va a presentar.' },
      { n: 'Saber preguntar', d: 'Las peticiones llegan vagas, y aclararlas antes de empezar ahorra días.' },
      { n: 'Constancia ante lo repetitivo', d: 'Limpiar datos es lento y repetitivo, y es la base de todo lo demás.' }
    ],
    tecnicas: [
      { n: 'SQL y bases de datos relacionales', d: 'Consultas con uniones, agrupaciones y filtros: la herramienta de todos los días.' },
      { n: 'Excel y tableros (Power BI o Looker Studio)', d: 'Tablas dinámicas y tableros que respondan preguntas concretas, no que muestren todo.' },
      { n: 'Limpieza y validación de datos', d: 'Detectar duplicados, huecos y valores raros antes de analizar.' },
      { n: 'Python para automatizar reportes', d: 'Scripts que cargan, transforman y publican datos sin pasos manuales.' },
      { n: 'Estadística básica', d: 'Promedios, dispersión y muestras, para no sacar conclusiones de un número aislado.' }
    ],
    cansa: 'Muchas veces el trabajo es limpiar y conciliar datos que otros capturaron mal, y las peticiones urgentes de reportes interrumpen lo que estabas construyendo. Con el tiempo puedes automatizar buena parte de eso.',
    ia: 'Los asistentes de IA ya escriben consultas SQL y fórmulas en segundos, y algunas herramientas de tableros dejan hacer preguntas en lenguaje natural. Saber si la cifra es correcta y qué significa para el negocio sigue siendo tu parte. Conviene que aprendas a usar estos asistentes y a revisar lo que generan.',
    refs: []
  },
  ml: {
    dia: 'Gran parte de tu semana se va en conseguir y entender datos: explorarlos, limpiar variables y decidir cuáles sirven para predecir. Entrenas modelos en Python, los comparas contra una línea base sencilla y anotas lo que probaste, incluso lo que no funcionó. En un puesto junior es común que también revises que un modelo ya en uso siga dando resultados razonables.',
    equipo: 'Trabajas con científicos de datos con más experiencia, que revisan tus experimentos, y con áreas de negocio que traen la pregunta y luego necesitan entender el resultado. Si el modelo se pone en marcha, te coordinas con ingeniería para integrarlo.',
    exito: 'Se mide en si el modelo mejora de verdad una decisión frente a lo que se hacía antes y en si sus resultados se sostienen con datos nuevos. También pesa que otros puedan reproducir y entender tu trabajo.',
    blandas: [
      { n: 'Escepticismo sano', d: 'Un resultado demasiado bueno casi siempre esconde un error en los datos.' },
      { n: 'Explicar a no especialistas', d: 'Cuentas qué hace el modelo, qué tan seguro es y en qué se equivoca.' },
      { n: 'Tolerancia a la frustración', d: 'La mayoría de los experimentos no mejoran nada, y eso también es información.' },
      { n: 'Registro de experimentos', d: 'Sin notas de qué probaste y con qué datos, no puedes repetir un resultado.' },
      { n: 'Criterio para elegir lo simple', d: 'A veces una regla sencilla resuelve mejor que un modelo.' }
    ],
    tecnicas: [
      { n: 'Python y SQL', d: 'Para explorar, preparar datos y entrenar modelos; las vacantes casi siempre los piden juntos.' },
      { n: 'Modelos supervisados y no supervisados', d: 'Regresión, clasificación y agrupamiento, con scikit-learn como punto de partida.' },
      { n: 'Evaluación e interpretación de modelos', d: 'Elegir la métrica adecuada, separar datos de prueba, detectar sobreajuste y explicar qué variables pesan (por ejemplo, con SHAP).' },
      { n: 'Estadística aplicada', d: 'Probabilidad, muestreo e intervalos para saber si una diferencia es real.' },
      { n: 'Fundamentos de LLM y RAG', d: 'Usar modelos de lenguaje con documentos propios y medir si responden bien; casi toda la documentación está en inglés.' }
    ],
    cansa: 'Pasas mucho más tiempo preparando datos y esperando entrenamientos que diseñando modelos, y muchos experimentos terminan sin mejora. Si imaginas un trabajo hecho sobre todo de matemáticas, la parte operativa puede sorprenderte.',
    ia: 'Los modelos de lenguaje grandes cambiaron el día a día: muchos problemas que antes pedían entrenar un modelo propio hoy se resuelven adaptando uno existente. Por eso varias vacantes, incluidas algunas de este mapa, ya piden evaluar respuestas generativas y usar RAG, además de lo clásico. La estadística y la evaluación siguen siendo lo que te deja distinguir un sistema que funciona de uno que solo lo parece.',
    refs: []
  },
  bak: {
    dia: 'Tu día gira alrededor de tickets: una función nueva en una API, un error reportado o una consulta lenta. Lees el código que escribieron otros antes de cambiarlo, escribes el tuyo con sus pruebas y lo subes a revisión en Git. Una parte del tiempo se va en juntas cortas de equipo y en entender con exactitud qué debe hacer una regla de negocio.',
    equipo: 'Trabajas en un equipo de desarrollo junto con frontend, QA y alguien que define prioridades, como un líder técnico o de producto. Tus compañeros revisan tu código y tú revisas el suyo.',
    exito: 'Se nota en que lo que entregas funciona, no rompe lo que ya existía y otra persona puede entenderlo y mantenerlo. Con el tiempo también cuenta que tus servicios respondan rápido y fallen poco.',
    blandas: [
      { n: 'Recibir revisiones sin tomarlo personal', d: 'Las revisiones de código son diarias y son la forma más rápida de aprender.' },
      { n: 'Leer código ajeno con paciencia', d: 'La mayor parte del código con el que trabajas ya existía cuando llegaste.' },
      { n: 'Pedir ayuda pronto', d: 'Atorarte un día entero en silencio cuesta más que preguntar.' },
      { n: 'Estimar y avisar a tiempo', d: 'Decir cuánto te tomará algo, y avisar en cuanto ves que no alcanza, ordena a todo el equipo.' },
      { n: 'Hacerte cargo de lo que entregas', d: 'Si algo falla en producción, ayudas a encontrar la causa.' }
    ],
    tecnicas: [
      { n: 'Fundamentos de programación en un lenguaje', d: 'Python, Java, C# o PHP: dominar uno bien vale más que conocer cinco por encima.' },
      { n: 'Bases de datos relacionales y SQL', d: 'Diseñar tablas, escribir consultas y entender por qué una consulta es lenta.' },
      { n: 'APIs y servicios web (REST)', d: 'Diseñar rutas, validar lo que entra y devolver errores claros.' },
      { n: 'Git y GitHub', d: 'Ramas, commits y pull requests para trabajar en equipo sin pisarse.' },
      { n: 'Pruebas automatizadas', d: 'Pruebas que corren solas y avisan si un cambio rompió algo.' }
    ],
    cansa: 'Buena parte del trabajo es mantener y corregir código antiguo, no crear desde cero, y un error puede tardar horas en encontrarse. Al cierre de un sprint o antes de un lanzamiento, los cambios urgentes se acumulan.',
    ia: 'Los asistentes de código ya escriben funciones, pruebas y consultas a partir de una descripción, y eso acelera las tareas repetitivas. Pasas más tiempo leyendo y revisando código generado y menos escribiéndolo línea por línea. Por eso pesan más los fundamentos: sin ellos no sabes si lo que te dio el asistente es correcto o seguro.',
    refs: []
  },
  web: {
    dia: 'Tu semana mezcla pantallas y servidor: armas una vista en React o Vue, la conectas con una API y ajustas la base de datos si hace falta. Pruebas cómo se ve en el celular, corriges detalles que reportó alguien que la usó y publicas el cambio. Con frecuencia platicas con diseño o con producto para decidir qué versión sale primero.',
    equipo: 'Trabajas con diseñadores, con quien define el producto y con otros desarrolladores; en una startup o un equipo chico puede que hagas un poco de todo. El contacto con usuarios o clientes suele ser más directo que en backend.',
    exito: 'Se nota cuando la gente usa lo que hiciste sin pedir ayuda y vuelve a usarlo. Cuenta más entregar seguido, en partes pequeñas que funcionan, que una versión perfecta que tarda meses.',
    blandas: [
      { n: 'Empatía con quien usa la app', d: 'Lo que a ti te parece obvio puede confundir a otra persona.' },
      { n: 'Tolerancia al cambio', d: 'Una pantalla terminada puede cambiar la próxima semana por lo que aprendiste de los usuarios.' },
      { n: 'Priorizar', d: 'Siempre hay más ideas que tiempo, y decidir qué va primero se aprende.' },
      { n: 'Colaborar con diseño', d: 'Partes de bocetos ajenos y cuidas que lo construido respete su intención.' },
      { n: 'Autonomía', d: 'En equipos pequeños nadie te dice cada paso: avanzas y preguntas lo justo.' }
    ],
    tecnicas: [
      { n: 'HTML, CSS y JavaScript o TypeScript', d: 'La base de cualquier interfaz web; los frameworks se aprenden encima.' },
      { n: 'Un framework de frontend (React o Vue)', d: 'Componentes, estado y rutas para que una interfaz crezca sin desordenarse.' },
      { n: 'Backend sencillo y bases relacionales', d: 'Una API en Node, Python o Java con una base como PostgreSQL detrás.' },
      { n: 'Control de versiones y despliegue', d: 'Git para el trabajo en equipo y un servicio en la nube para publicar.' },
      { n: 'Pruebas y accesibilidad básica', d: 'Que la app funcione en distintos dispositivos y se pueda usar con teclado o lector de pantalla.' }
    ],
    cansa: 'Los requisitos cambian seguido y a veces rehaces una pantalla que ya estaba terminada. Seguirle el paso a herramientas que cambian rápido también cansa, aunque no hace falta aprender todo lo nuevo.',
    ia: 'Las herramientas de IA ya generan una primera versión de una interfaz a partir de una descripción o un boceto, y eso acelera mucho el arranque. El valor se mueve hacia decidir qué construir, cuidar la experiencia y revisar que el código generado sea mantenible y accesible. También hay cada vez más productos con IA adentro, y alguien tiene que integrarla bien.',
    refs: []
  },
  rsk: {
    dia: 'Trabajas entre hojas de cálculo, bases de datos y modelos: revisas información de pólizas o siniestros, calculas cuánto podría perderse en distintos escenarios y preparas el soporte para fijar un precio o aceptar un riesgo. Simular escenarios con datos históricos y anotar los supuestos es parte habitual de la semana. En suscripción, además, revisas solicitudes concretas y decides con criterios técnicos si se aceptan y en qué condiciones.',
    equipo: 'Trabajas con actuarios, suscriptores y áreas de finanzas, y a veces con reaseguradoras o agentes; muchos vienen de actuaría o ingeniería, no de computación. Saber programar suele valorarse mucho porque automatiza cálculos que antes se hacían a mano.',
    exito: 'Lo que cuenta es que tus estimaciones se sostengan cuando llegan los datos reales y que tus supuestos estén claros y se puedan auditar. Un error aquí cuesta dinero, así que la precisión pesa más que la velocidad.',
    blandas: [
      { n: 'Rigor con los supuestos', d: 'Un supuesto mal anotado puede cambiar un precio o una reserva.' },
      { n: 'Decidir con información incompleta', d: 'Nunca hay datos perfectos y aun así hay que dar un rango razonable.' },
      { n: 'Explicar el riesgo en lenguaje llano', d: 'Directivos y clientes necesitan entender qué significa una probabilidad para ellos.' },
      { n: 'Responsabilidad profesional', d: 'Tus cálculos influyen en precios, reservas y la solidez de una empresa.' },
      { n: 'Ganas de aprender el negocio', d: 'Seguros y finanzas tienen su propio vocabulario y reglas, y se aprenden en el camino.' }
    ],
    tecnicas: [
      { n: 'Probabilidad y estadística', d: 'Distribuciones, valores esperados y eventos raros pero costosos.' },
      { n: 'Simulación (Monte Carlo)', d: 'Ver miles de escenarios posibles en lugar de uno solo.' },
      { n: 'Python o R, y SQL', d: 'Trabajar con historiales de pólizas y siniestros sin depender solo de hojas de cálculo.' },
      { n: 'Evaluación de riesgos físicos', d: 'Leer reportes de inspección de plantas e instalaciones y entender qué puede fallar, que es lo que revisa un suscriptor de daños.' },
      { n: 'Nociones de administración de riesgos y finanzas', d: 'Conceptos como prima, reserva y reaseguro, que aparecen en cada conversación, y bastante lectura en inglés.' }
    ],
    cansa: 'En temporadas de renovaciones o cierres el trabajo puede volverse repetitivo, y la regulación obliga a documentar mucho. Los cambios de sistemas suelen ir lento porque un error tiene consecuencias financieras.',
    ia: 'En seguros, la IA se usa para leer documentos como pólizas y reportes de siniestros, para encontrar patrones en muchos datos y para acelerar la programación. Las decisiones sobre riesgo siguen necesitando a alguien que entienda los supuestos y responda por ellos. Que un modelo se pueda explicar pesa mucho en este sector.',
    refs: []
  },
  con: {
    dia: 'Tu semana se reparte entre reuniones con el cliente para entender cómo trabaja, documentos donde levantas requisitos y diagramas de procesos, y trabajo técnico: configurar una herramienta, probar una solución o revisar lo que entrega el equipo de desarrollo. Es común cambiar de proyecto o de cliente cada pocos meses. En los primeros años se hace mucho análisis, pruebas y documentación.',
    equipo: 'Trabajas en un equipo de proyecto con un líder o gerente, otros consultores y desarrolladores, y del otro lado con personas del cliente de distintas áreas. Pasas buena parte del tiempo traduciendo entre lo que el negocio necesita y lo que el equipo técnico puede construir. Si el puesto es de analista de negocio dentro de una empresa, tus «clientes» son otras áreas de la misma compañía y el proyecto cambia con menos frecuencia.',
    exito: 'Te evalúan por la satisfacción del cliente, por entregar en tiempo y dentro de lo acordado, y porque tus entregables (requisitos, pruebas, presentaciones) no tengan que rehacerse.',
    blandas: [
      { n: 'Escuchar y hacer buenas preguntas', d: 'El cliente rara vez describe su problema real a la primera.' },
      { n: 'Facilitar reuniones', d: 'Sacas acuerdos de juntas con personas de varias áreas que quieren cosas distintas.' },
      { n: 'Adaptabilidad', d: 'Cada cliente tiene otra cultura, otras herramientas y otro ritmo.' },
      { n: 'Organización', d: 'Llevas varias tareas, entregas y fechas a la vez.' },
      { n: 'Manejo de expectativas', d: 'Decir a tiempo lo que no se puede hacer evita conflictos después.' }
    ],
    tecnicas: [
      { n: 'Levantamiento de requisitos y diagramación de procesos', d: 'Documentar qué necesita el cliente y dibujar sus procesos para que todos entiendan lo mismo.' },
      { n: 'Metodologías ágiles', d: 'Scrum o Kanban para entregar por partes y ajustar con el cliente.' },
      { n: 'Bases de datos relacionales y Excel', d: 'Consultar y cruzar información del cliente para sustentar un diagnóstico.' },
      { n: 'Desarrollo básico en Java o web', d: 'Lo suficiente para entender lo que construye el equipo y armar prototipos o pruebas.' },
      { n: 'Redes y nube a nivel general', d: 'Entender cómo se conectan los sistemas de una empresa para proponer soluciones realistas.' }
    ],
    cansa: 'Los tiempos los pone el cliente, así que hay temporadas de mucha presión y de documentación extensa. Cambiar de proyecto a menudo también significa empezar de nuevo con gente distinta varias veces al año, algo que puede cansar si prefieres profundizar en un solo sistema.',
    ia: 'La IA ya ayuda a redactar documentos, resumir reuniones y armar prototipos rápidos, tareas que ocupaban buena parte del tiempo de un consultor junior. Al mismo tiempo, muchas empresas buscan consultoría justo para saber cómo adoptar IA, lo que abre proyectos nuevos. Lo que más pesa es entender el problema del cliente y recomendar con criterio cuándo la IA conviene y cuándo no.',
    refs: []
  },
  sec: {
    dia: 'En un puesto de entrada, por lo general en un centro de operaciones de seguridad (SOC), tu turno se va en revisar alertas en un SIEM, investigar si son ataques reales o falsas alarmas y documentar lo que encontraste. Otros días revisas configuraciones, das seguimiento a parches o corres escaneos de vulnerabilidades. Cuando hay un incidente, sigues un procedimiento y escalas a alguien con más experiencia.',
    equipo: 'Trabajas con otros analistas de tu turno y con un nivel superior que atiende lo más complejo, y te coordinas con infraestructura y desarrollo para corregir lo que encuentras. A veces explicas un riesgo a áreas que preferirían no cambiar nada.',
    exito: 'Haces bien tu trabajo si detectas a tiempo lo importante sin ahogarte en falsas alarmas, documentas bien cada caso y los incidentes se contienen rápido. Con el tiempo también cuenta que propongas mejoras para que el mismo tipo de alerta no se repita.',
    blandas: [
      { n: 'Calma bajo presión', d: 'En un incidente hay que seguir el procedimiento aunque todo parezca urgente.' },
      { n: 'Constancia para investigar', d: 'Entender una alerta es seguir pistas, a veces durante horas, hasta saber qué pasó.' },
      { n: 'Ética y discreción', d: 'Tienes acceso a información sensible y a técnicas que podrían hacer daño.' },
      { n: 'Pensar como atacante', d: 'Preguntarte cómo abusarías de un sistema te ayuda a ver dónde es débil.' },
      { n: 'Aprendizaje continuo', d: 'Las amenazas y las herramientas cambian cada año.' }
    ],
    tecnicas: [
      { n: 'Redes (TCP/IP, DNS, HTTP)', d: 'Para distinguir el tráfico normal del sospechoso.' },
      { n: 'Linux y Windows a nivel de administración', d: 'Procesos, permisos y registros, que es donde quedan las huellas de un ataque.' },
      { n: 'Herramientas SIEM', d: 'Splunk, QRadar o similares para buscar y correlacionar eventos.' },
      { n: 'Análisis de vulnerabilidades', d: 'Escáneres y criterios para decidir qué corregir primero.' },
      { n: 'Respuesta a incidentes', d: 'Contener, investigar y documentar siguiendo un procedimiento.' }
    ],
    cansa: 'Revisar muchas alertas que resultan falsas puede volverse monótono, y en un SOC es común trabajar por turnos, incluidas noches o fines de semana. Durante un incidente la presión sube mucho.',
    ia: 'Las plataformas de seguridad ya incluyen IA que resume alertas, agrupa eventos parecidos y sugiere los primeros pasos de una investigación, lo que quita parte del trabajo repetitivo del nivel de entrada. Los atacantes también la usan, por ejemplo para escribir correos de phishing más creíbles. Y los sistemas con IA traen riesgos propios, como la inyección de instrucciones o las fugas de datos, que alguien tiene que saber revisar.',
    refs: []
  },
  inf: {
    dia: 'Tu día alterna entre lo planeado y lo que se rompe: automatizas un despliegue o ajustas un servidor, y de pronto atiendes una alerta porque un servicio dejó de responder. Revisas logs y métricas en la consola de la nube, escribes scripts para no repetir tareas a mano y documentas cómo está armado cada sistema. Es frecuente empezar en operación o soporte, a veces con guardias.',
    equipo: 'Trabajas con los equipos de desarrollo, que necesitan dónde correr su software, y con seguridad, que revisa permisos y configuraciones. En tu equipo hay personas con más experiencia que aprueban los cambios importantes antes de aplicarlos.',
    exito: 'Los indicadores son que los sistemas estén disponibles, que los despliegues salgan sin sobresaltos y que el costo de la nube no se dispare. Cuando algo falla, cuenta cuánto tardas en detectarlo y restablecerlo.',
    blandas: [
      { n: 'Orden ante una caída', d: 'Cuando un servicio está abajo, ayuda más un diagnóstico paso a paso que la prisa.' },
      { n: 'Documentar', d: 'Lo que no está escrito depende de que tú estés disponible.' },
      { n: 'Pensar en lo que puede fallar', d: 'Prever errores antes de un cambio evita muchas noches malas.' },
      { n: 'Colaborar con desarrollo', d: 'Tu trabajo es facilitar que otros entreguen, no frenarlos.' },
      { n: 'Paciencia para depurar', d: 'Una falla puede venir de la red, del disco o de una configuración olvidada.' }
    ],
    tecnicas: [
      { n: 'Linux y shell', d: 'Servicios, procesos, disco y logs: casi todo corre ahí.' },
      { n: 'Servicios de nube (AWS, Azure o GCP)', d: 'Servidores, permisos (IAM), bases administradas y su consola.' },
      { n: 'Contenedores y despliegue automático', d: 'Docker y pipelines (CI/CD) que prueban y publican cada cambio sin pasos manuales.' },
      { n: 'Scripts y automatización', d: 'Bash o Python para que las tareas repetidas no dependan de una persona.' },
      { n: 'Monitoreo y logs', d: 'Métricas y alertas que avisan de un problema antes que los usuarios.' }
    ],
    cansa: 'Las guardias y las fallas fuera de horario pueden cansar, y cuando todo funciona bien tu trabajo casi no se nota. Mucho del día es mantenimiento: actualizar, parchar y revisar configuraciones.',
    ia: 'Hoy un asistente genera en segundos un script, un archivo de configuración o una búsqueda en los logs, y algunas plataformas resumen incidentes o sugieren la causa probable. Eso obliga a revisar con más cuidado, porque una configuración mal generada puede abrir un hueco de seguridad o costar dinero. Además, alguien tiene que poner en marcha y vigilar los sistemas con IA, un trabajo nuevo que se apoya en lo de siempre.',
    refs: []
  },
  inv: {
    dia: 'Durante la tesis o la maestría, tu semana combina leer artículos, programar experimentos o avanzar en una demostración, y reunirte con tu asesor para revisar avances. Hay días enteros de escribir: notas, reportes y, al final, un artículo o la tesis. Si estás en un laboratorio, también ayudas en proyectos de otros y presentas en seminarios.',
    equipo: 'Trabajas con tu asesor, con otros estudiantes del laboratorio y a veces con grupos de otras universidades. Mucho del trabajo es individual, pero las ideas mejoran al discutirlas en seminarios y reuniones de grupo.',
    exito: 'Cuenta tener preguntas bien planteadas y resultados que otros puedan revisar y reproducir, y que la tesis o la publicación avancen. En el corto plazo, se nota en avances constantes con tu asesor.',
    blandas: [
      { n: 'Tolerancia a no saber', d: 'Pasas semanas con una pregunta abierta antes de ver un avance.' },
      { n: 'Disciplina sin supervisión diaria', d: 'Nadie revisa tu horario; el avance depende de ti.' },
      { n: 'Recibir críticas', d: 'Asesores y revisores van a cuestionar tu trabajo, y eso lo mejora.' },
      { n: 'Escribir con claridad', d: 'Un buen resultado mal explicado no convence a nadie.' },
      { n: 'Curiosidad sostenida', d: 'Es lo que te mantiene en un mismo problema durante meses.' }
    ],
    tecnicas: [
      { n: 'Lectura de artículos científicos', d: 'Encontrar trabajos relacionados, casi todos en inglés, entender su método y ubicar qué falta.' },
      { n: 'Matemáticas de tu tema', d: 'Probabilidad, álgebra lineal, lógica o lo que pida tu área, con profundidad.' },
      { n: 'Programación para experimentos', d: 'Código ordenado y reproducible, normalmente en Python, para probar ideas.' },
      { n: 'Diseño experimental y análisis de resultados', d: 'Comparar contra una línea base, repetir corridas y reportar la variación con honestidad.' },
      { n: 'Escritura técnica en LaTeX', d: 'El formato habitual para artículos y tesis en computación.' }
    ],
    cansa: 'Los avances son lentos e inciertos: un experimento puede fallar durante semanas y una publicación puede tardar meses en aceptarse. Las becas de posgrado suelen pagar menos que un puesto en la industria.',
    ia: 'Puedes apoyarte en la IA para buscar y resumir literatura, escribir código de experimentos y pulir la redacción, lo que acelera tareas que antes tomaban semanas. También abrió preguntas de investigación nuevas sobre cómo evaluar, explicar o hacer más seguros estos sistemas. Usarla bien exige verificar cada cita y cada resultado, porque puede inventar referencias con total seguridad.',
    refs: []
  }
};

var REFS = {};

var REFS_GENERALES = [];

var REFS_PENDIENTES = true;

if (typeof module !== 'undefined') module.exports = { PERFILES: PERFILES, REFS: REFS, REFS_GENERALES: REFS_GENERALES, REFS_PENDIENTES: REFS_PENDIENTES };
