# Sistema Integral de Evaluaciones de Recursos Humanos (RRHH)

Plataforma completa en español conectada a **Supabase** para evaluar y seleccionar personal — preconfigurada con la batería integral de **9 exámenes (126 preguntas)** para **Asesoras Comerciales** y extensible a cualquier nueva vacante de la empresa.

## 1. Instalación de Base de Datos en Supabase

1. Ingresa a tu proyecto de Supabase (`https://zsjanubbxzvmilgeinju.supabase.co`).
2. Ve a **SQL Editor** → **New query**.
3. Abre el archivo `supabase/schema.sql`, copia todo su contenido y presiona **RUN**.
4. Esto creará automáticamente:
   - Tablas protegidas con **Row Level Security (RLS)** y 21 funciones RPC seguras.
   - Usuario Administrador encriptado con `pgcrypto` (bcrypt):
     - **Usuario:** `Dilan1901`
     - **Contraseña:** `Dilan_1997`
   - Vacante activa **Asesora Comercial** con pesos configurados al 100%.
   - Los **9 exámenes completos (126 preguntas)**:
     1. Personalidad Big Five (OCEAN) + Escala de Sinceridad (24 preguntas)
     2. Perfil Conductual DISC — Elección forzada MÁS/MENOS (16 bloques)
     3. Inteligencia Emocional y Resiliencia Comercial (15 preguntas)
     4. Test Psicotécnico Cognitivo — Lógica, Verbal y Atención al Detalle (15 preguntas)
     5. Cálculo Comercial, Descuentos, IVA y Metas (12 preguntas)
     6. Ventas Consultivas, Negociación y Manejo de Objeciones (15 casos SJT)
     7. Atención al Cliente, Experiencia (CX) y Comunicación (12 casos SJT)
     8. Ética Profesional, Integridad y Confiabilidad con alertas automáticas (12 dilemas)
     9. Casos Prácticos Comerciales y Redacción — Roleplay Abierto (5 casos con rúbrica y calificación manual RRHH)

## 2. Ejecución Local

```bash
npm install
npm run dev
```

Abre `http://localhost:5173` en tu navegador.
