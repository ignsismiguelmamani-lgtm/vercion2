function cargarLista(clave) {
    try {
        const dato = localStorage.getItem(clave);
        const valor = dato ? JSON.parse(dato) : [];
        return Array.isArray(valor) ? valor : [];
    } catch (error) {
        console.warn("No se pudo leer " + clave + ". Se inicia una lista vacía.", error);
        return [];
    }
}

function cargarObjeto(clave, defecto) {
    try {
        const dato = localStorage.getItem(clave);
        const valor = dato ? JSON.parse(dato) : defecto;
        return (valor && typeof valor === "object") ? valor : defecto;
    } catch (error) {
        return defecto;
    }
}

// Límites oficiales de puestos por feria
const LIMITES_FERIA_DEFECTO = {
    "Feria del Jueves": 400,
    "Feria del Domingo": 1000,
    "Feria del Martes": 650
};

let comerciantes = cargarLista("comerciantes");
let puestos = cargarLista("puestos");
let patentes = cargarLista("patentes");
let pagos = cargarLista("pagos");
let reportesCiudadanos = cargarLista("reportesCiudadanos");
let solicitudesSecretaria = cargarLista("solicitudesSecretaria");
let bitacoraInspecciones = cargarLista("bitacoraInspecciones");
let limitesFeria = cargarObjeto("limitesFeria", { ...LIMITES_FERIA_DEFECTO });

// Migrar datos antiguos de solicitudesPublicas si existieran
(function migrarSolicitudesAntiguas() {
    const antiguas = cargarLista("solicitudesPublicas");
    if (antiguas.length > 0) {
        antiguas.forEach(item => {
            if (String(item.tipo || "").startsWith("Reporte:")) {
                if (!reportesCiudadanos.some(r => r.codigo === item.codigo)) {
                    reportesCiudadanos.push({
                        codigo: item.codigo,
                        nombre: item.nombre || "Anónimo",
                        lugar: item.lugar || "No especificado",
                        tipo: item.tipo.replace(/^Reporte:\s*/i, ""),
                        detalle: item.detalle || "",
                        fecha: item.fecha || new Date().toLocaleDateString("es-BO"),
                        estado: item.estado || "Pendiente",
                        respuesta: item.respuesta || ""
                    });
                }
            } else {
                if (!solicitudesSecretaria.some(s => s.codigo === item.codigo)) {
                    solicitudesSecretaria.push({
                        codigo: item.codigo,
                        nombre: item.nombre || "Ciudadano",
                        contacto: item.contacto || "",
                        tipo: item.tipo || "Consulta general",
                        detalle: item.detalle || "",
                        fecha: item.fecha || new Date().toLocaleDateString("es-BO"),
                        estado: item.estado || "Recibida",
                        respuestaSecretaria: item.respuestaSecretaria || ""
                    });
                }
            }
        });
        localStorage.removeItem("solicitudesPublicas");
    }
})();

let usuarioActivo = "";
let escanerQRInstancia = null;
const FIRMA_MUNICIPAL = "MUNI-CBBA-2026-SEC";

function guardarDatos() {
    try {
        localStorage.setItem("comerciantes", JSON.stringify(comerciantes));
        localStorage.setItem("puestos", JSON.stringify(puestos));
        localStorage.setItem("patentes", JSON.stringify(patentes));
        localStorage.setItem("pagos", JSON.stringify(pagos));
        localStorage.setItem("reportesCiudadanos", JSON.stringify(reportesCiudadanos));
        localStorage.setItem("solicitudesSecretaria", JSON.stringify(solicitudesSecretaria));
        localStorage.setItem("bitacoraInspecciones", JSON.stringify(bitacoraInspecciones));
        localStorage.setItem("limitesFeria", JSON.stringify(limitesFeria));
        return true;
    } catch (error) {
        alert("El navegador no permitió guardar los datos. Abre el sistema con Chrome o Edge y habilita el almacenamiento del sitio.");
        console.error(error);
        return false;
    }
}

function obtenerTotalReportes() {
    return reportesCiudadanos.length;
}

function obtenerTotalSolicitudes() {
    return solicitudesSecretaria.length;
}

function actualizarContadoresNavAdmin() {
    const nav = document.querySelector("#sistema nav");
    if (!nav) return;
    const botones = nav.querySelectorAll("button");
    botones.forEach(btn => {
        if (btn.textContent.startsWith("Reportes")) {
            btn.textContent = `Reportes (${reportesCiudadanos.length})`;
        } else if (btn.textContent.startsWith("Solicitudes")) {
            btn.textContent = `Solicitudes (${solicitudesSecretaria.length})`;
        }
    });
}

// =====================================================
// CODIFICACION CIFRADA INTERNA DEL QR (SOLO LECTURA INSPECTOR)
// =====================================================
function cifrarContenidoQR(objeto) {
    const json = JSON.stringify(objeto);
    const bytes = new TextEncoder().encode(json);
    const claveBytes = new TextEncoder().encode(FIRMA_MUNICIPAL);
    let xorStr = "";
    for (let i = 0; i < bytes.length; i++) {
        xorStr += String.fromCharCode(bytes[i] ^ claveBytes[i % claveBytes.length]);
    }
    return "MUNI_QR::" + btoa(xorStr);
}

function descifrarContenidoQR(textoCrudo) {
    const limpio = String(textoCrudo || "").trim();
    if (!limpio.startsWith("MUNI_QR::")) {
        throw new Error("El código escaneado no pertenece al sistema municipal autorizado.");
    }
    const base64 = limpio.slice("MUNI_QR::".length);
    const xorStr = atob(base64);
    const claveBytes = new TextEncoder().encode(FIRMA_MUNICIPAL);
    const bytes = new Uint8Array(xorStr.length);
    for (let i = 0; i < xorStr.length; i++) {
        bytes[i] = xorStr.charCodeAt(i) ^ claveBytes[i % claveBytes.length];
    }
    const datos = JSON.parse(new TextDecoder().decode(bytes));
    if (datos.sig !== FIRMA_MUNICIPAL) {
        throw new Error("Firma de seguridad inválida.");
    }
    return datos;
}

function calcularEstadoFinancieroPuesto(puesto) {
    const costoTotal = Number(puesto.costoTotal) || 0;
    const pagoInicial = Number(puesto.pagoInicial) || 0;

    const nombreTitular = (puesto.clienteNombre || "").trim().toLowerCase();
    const numPatente = (puesto.patenteNumero || "").trim().toLowerCase();
    const numPuesto = (puesto.numero || "").trim().toLowerCase();

    const pagosRelacionados = pagos.filter(pg => {
        const pgNombre = (pg.nombre || "").trim().toLowerCase();
        const pgPatente = (pg.patente || "").trim().toLowerCase();
        return (nombreTitular && pgNombre === nombreTitular) ||
               (numPatente && pgPatente === numPatente) ||
               (numPuesto && pgPatente === numPuesto);
    });

    const sumaPagosCaja = pagosRelacionados.reduce((acc, item) => acc + (Number(item.monto) || 0), 0);
    const totalPagado = sumaPagosCaja > 0 ? sumaPagosCaja : pagoInicial;
    const saldoPendiente = Math.max(0, costoTotal - totalPagado);

    const patentesRelacionadas = patentes.filter(pt =>
        (numPuesto && (pt.puesto || "").trim().toLowerCase() === numPuesto) ||
        (nombreTitular && (pt.comerciante || "").trim().toLowerCase() === nombreTitular)
    );

    return {
        costoTotal,
        totalPagado,
        saldoPendiente,
        pagosRelacionados,
        patentesRelacionadas
    };
}

function construirPayloadQRProtegido(puesto) {
    const fin = calcularEstadoFinancieroPuesto(puesto);
    const clienteEncontrado = comerciantes.find(
        c => (c.nombre || "").trim().toLowerCase() === (puesto.clienteNombre || "").trim().toLowerCase()
    );

    const payload = {
        sig: FIRMA_MUNICIPAL,
        p: puesto.numero,
        m: puesto.mercado,
        f: puesto.feria || "Mercado Regular",
        r: puesto.rubro,
        e: puesto.estado || "Ocupado",
        cn: puesto.clienteNombre || "Sin asignar",
        cc: puesto.clienteCarnet || (clienteEncontrado ? clienteEncontrado.carnet : "N/R"),
        ct: puesto.clienteTelefono || (clienteEncontrado ? clienteEncontrado.telefono : "N/R"),
        pt: puesto.patenteNumero || (fin.patentesRelacionadas[0]?.numero || "Sin patente"),
        pv: fin.patentesRelacionadas[0]?.fecha || "No registrada",
        tot: fin.costoTotal,
        pag: fin.totalPagado,
        fal: fin.saldoPendiente,
        reg: fin.pagosRelacionados.slice(-5).map(pg => ({
            f: pg.fecha,
            m: Number(pg.monto) || 0,
            met: pg.metodo || "Efectivo"
        })),
        gen: new Date().toLocaleDateString("es-BO")
    };

    return cifrarContenidoQR(payload);
}

// =====================================================
// LÍMITES DE PUESTOS POR FERIA (JUEVES 400, DOMINGO 1000, MARTES 650)
// =====================================================
function contarPuestosEnFeria(nombreFeria) {
    return puestos.filter(p => (p.feria || "") === nombreFeria).length;
}

function obtenerCupoFeria(nombreFeria) {
    const limite = Number(limitesFeria[nombreFeria]);
    if (!Number.isFinite(limite) || limite <= 0) {
        return { limite: null, ocupados: contarPuestosEnFeria(nombreFeria), disponibles: null };
    }
    const ocupados = contarPuestosEnFeria(nombreFeria);
    const disponibles = Math.max(0, limite - ocupados);
    return { limite, ocupados, disponibles };
}

function renderizarTarjetasFeriasHTML(permitirEditarLimite = false) {
    const ferias = ["Feria del Jueves", "Feria del Domingo", "Feria del Martes"];
    return `
        <div class="ferias-grid">
            ${ferias.map(nombreFeria => {
                const cupo = obtenerCupoFeria(nombreFeria);
                const porcentaje = cupo.limite ? Math.min(100, Math.round((cupo.ocupados / cupo.limite) * 100)) : 0;
                const lleno = cupo.limite !== null && cupo.disponibles <= 0;
                return `
                    <div class="feria-card">
                        <h4>${escaparHTML(nombreFeria)}</h4>
                        <div><strong>Límite total:</strong> ${cupo.limite} puestos</div>
                        <div><strong>Registrados:</strong> ${cupo.ocupados}</div>
                        <div><strong>Disponibles:</strong> <strong style="color:${lleno ? "#c74343" : "#27965b"};">${cupo.disponibles}</strong></div>
                        <div class="barra-cupo">
                            <div class="barra-cupo-relleno ${lleno ? "lleno" : ""}" style="width:${porcentaje}%;"></div>
                        </div>
                        ${permitirEditarLimite ? `
                            <div style="margin-top:8px;">
                                <input type="number" min="1" id="lim_${nombreFeria.replace(/\s+/g, "_")}" value="${cupo.limite}" style="width:95px; padding:6px;">
                                <button type="button" onclick="actualizarLimiteFeria('${nombreFeria}')" style="padding:6px 10px; font-size:12px;">Guardar límite</button>
                            </div>
                        ` : ""}
                    </div>
                `;
            }).join("")}
        </div>
    `;
}

function actualizarLimiteFeria(nombreFeria) {
    const inputId = "lim_" + nombreFeria.replace(/\s+/g, "_");
    const nuevoLimite = Number(document.getElementById(inputId)?.value);
    const ocupados = contarPuestosEnFeria(nombreFeria);

    if (!Number.isFinite(nuevoLimite) || nuevoLimite < 1) {
        alert("Ingresa un límite válido mayor a 0.");
        return;
    }
    if (nuevoLimite < ocupados) {
        alert(`No puedes poner un límite (${nuevoLimite}) menor a los puestos ya registrados en ${nombreFeria} (${ocupados}).`);
        return;
    }

    limitesFeria[nombreFeria] = nuevoLimite;
    guardarDatos();
    mostrarPuestos();
    alert(`Límite de ${nombreFeria} actualizado a ${nuevoLimite} puestos.`);
}

// =====================================================
// PANEL PRINCIPAL DEL ADMINISTRADOR (TODO LO REGISTRADO)
// =====================================================
function mostrarInicio() {
    actualizarContadoresNavAdmin();
    let totalRecaudado = pagos.reduce((total, pago) => total + (Number(pago.monto) || 0), 0);

    let hoy = new Date();
    hoy.setHours(0, 0, 0, 0);

    let vencidas = patentes.filter(p =>
        new Date(p.fecha + "T00:00:00") < hoy
    ).length;

    let cupoJueves = obtenerCupoFeria("Feria del Jueves");
    let cupoDomingo = obtenerCupoFeria("Feria del Domingo");
    let cupoMartes = obtenerCupoFeria("Feria del Martes");
    let totalDisponiblesFerias = (cupoJueves.disponibles || 0) + (cupoDomingo.disponibles || 0) + (cupoMartes.disponibles || 0);

    let reportesPendientes = reportesCiudadanos.filter(r => r.estado !== "Resuelto").length;
    let solicitudesPendientes = solicitudesSecretaria.filter(s => s.estado === "Recibida" || s.estado === "En revisión").length;

    document.getElementById("contenido").innerHTML = `
        <h2>Panel principal — Resumen General Conectado</h2>
        <p>Vista centralizada con todo lo registrado en el sistema municipal.</p>

        <div class="estadisticas">
            <div class="tarjeta">
                <h3>Comerciantes</h3>
                <h1>${comerciantes.length}</h1>
                <p>Titulares registrados</p>
            </div>
            <div class="tarjeta">
                <h3>Puestos / Ferias</h3>
                <h1>${puestos.length}</h1>
                <p>Cupos libres en ferias: ${totalDisponiblesFerias}</p>
            </div>
            <div class="tarjeta">
                <h3>Patentes</h3>
                <h1>${patentes.length}</h1>
                <p>Vencidas: ${vencidas}</p>
            </div>
            <div class="tarjeta">
                <h3>Total recaudado</h3>
                <h1>Bs ${totalRecaudado.toFixed(2)}</h1>
                <p>${pagos.length} pago(s) registrados</p>
            </div>
            <div class="tarjeta">
                <h3>Reportes clientes</h3>
                <h1>${reportesCiudadanos.length}</h1>
                <p>Pendientes: ${reportesPendientes}</p>
            </div>
            <div class="tarjeta">
                <h3>Solicitudes secretaría</h3>
                <h1>${solicitudesSecretaria.length}</h1>
                <p>Sin resolver: ${solicitudesPendientes}</p>
            </div>
        </div>

        <h3>Capacidad y cupos disponibles por feria</h3>
        ${renderizarTarjetasFeriasHTML(false)}

        <h3>Últimos puestos y adjudicaciones registradas</h3>
        <div class="tabla-responsive">
            <table>
                <thead>
                    <tr>
                        <th>Puesto</th>
                        <th>Feria / Mercado</th>
                        <th>Rubro</th>
                        <th>Titular</th>
                        <th>Pagado</th>
                        <th>Falta</th>
                    </tr>
                </thead>
                <tbody>
                    ${puestos.length === 0
                        ? `<tr><td colspan="6">No hay puestos registrados todavía.</td></tr>`
                        : puestos.slice(-6).reverse().map(p => {
                            const fin = calcularEstadoFinancieroPuesto(p);
                            return `
                                <tr>
                                    <td>${escaparHTML(p.numero)}</td>
                                    <td>${escaparHTML(p.feria ? p.feria + " (" + p.mercado + ")" : p.mercado)}</td>
                                    <td>${escaparHTML(p.rubro)}</td>
                                    <td>${escaparHTML(p.clienteNombre || "Disponible")}</td>
                                    <td>Bs ${fin.totalPagado.toFixed(2)}</td>
                                    <td>Bs ${fin.saldoPendiente.toFixed(2)}</td>
                                </tr>
                            `;
                        }).join("")
                    }
                </tbody>
            </table>
        </div>

        <h3 style="margin-top:24px;">Últimos reportes de clientes y solicitudes a secretaría</h3>
        <div class="tabla-responsive">
            <table>
                <thead>
                    <tr>
                        <th>Código</th>
                        <th>Módulo</th>
                        <th>Ciudadano</th>
                        <th>Detalle / Tipo</th>
                        <th>Estado</th>
                    </tr>
                </thead>
                <tbody>
                    ${(reportesCiudadanos.length === 0 && solicitudesSecretaria.length === 0)
                        ? `<tr><td colspan="5">No hay reportes ni solicitudes registrados aún.</td></tr>`
                        : [
                            ...reportesCiudadanos.map(r => ({
                                codigo: r.codigo,
                                modulo: "Reportes (Cliente)",
                                ciudadano: r.nombre || "Anónimo",
                                resumen: `${r.tipo} — ${r.lugar}: ${r.detalle}`,
                                estado: r.estado
                            })),
                            ...solicitudesSecretaria.map(s => ({
                                codigo: s.codigo,
                                modulo: "Secretaría Municipal",
                                ciudadano: s.nombre || "Ciudadano",
                                resumen: `${s.tipo}: ${s.detalle}`,
                                estado: s.estado
                            }))
                        ].slice(-8).reverse().map(item => `
                            <tr>
                                <td>${escaparHTML(item.codigo)}</td>
                                <td>${escaparHTML(item.modulo)}</td>
                                <td>${escaparHTML(item.ciudadano)}</td>
                                <td>${escaparHTML(item.resumen)}</td>
                                <td>${escaparHTML(item.estado)}</td>
                            </tr>
                        `).join("")
                    }
                </tbody>
            </table>
        </div>
    `;
}

// =====================================================
// COMERCIANTES (CON EDITAR Y ELIMINAR)
// =====================================================
function mostrarComerciantes() {
    document.getElementById("contenido").innerHTML = `
        <h2>Registro de comerciantes</h2>

        <input id="nombre" placeholder="Nombre completo">
        <input id="carnet" placeholder="Número de carnet (CI)">
        <input id="telefono" placeholder="Número de teléfono">

        <button type="button" onclick="registrarComerciante()">Registrar comerciante</button>

        <div id="formularioEditarComerciante"></div>

        <h3>Lista de comerciantes</h3>

        <div class="tabla-responsive">
            <table border="1" cellpadding="10">
                <thead>
                    <tr>
                        <th>Nombre</th>
                        <th>Carnet</th>
                        <th>Teléfono</th>
                        <th>Acciones</th>
                    </tr>
                </thead>
                <tbody id="listaComerciantes"></tbody>
            </table>
        </div>
    `;
    actualizarLista();
}

function registrarComerciante() {
    let nombre = document.getElementById("nombre").value.trim();
    let carnet = document.getElementById("carnet").value.trim();
    let telefono = document.getElementById("telefono").value.trim();

    if (!nombre || !carnet || !telefono) {
        alert("Complete todos los campos");
        return;
    }

    comerciantes.push({ nombre, carnet, telefono });
    guardarDatos();
    actualizarLista();
    actualizarContadoresNavAdmin();

    document.getElementById("nombre").value = "";
    document.getElementById("carnet").value = "";
    document.getElementById("telefono").value = "";

    alert("Comerciante registrado");
}

function editarComerciante(indice) {
    const c = comerciantes[indice];
    if (!c) return;

    document.getElementById("formularioEditarComerciante").innerHTML = `
        <div class="caja-edicion">
            <h3>Editando comerciante</h3>
            <input id="editNombreCom" value="${escaparHTML(c.nombre)}" placeholder="Nombre completo">
            <input id="editCarnetCom" value="${escaparHTML(c.carnet)}" placeholder="Carnet">
            <input id="editTelCom" value="${escaparHTML(c.telefono)}" placeholder="Teléfono">
            <button type="button" class="btn-guardar" onclick="guardarEdicionComerciante(${indice})">Guardar cambios</button>
            <button type="button" class="btn-cancelar" onclick="cancelarEdicionComerciante()">Cancelar</button>
        </div>
    `;
}

function guardarEdicionComerciante(indice) {
    const nombreAnterior = comerciantes[indice].nombre;
    const nombre = document.getElementById("editNombreCom").value.trim();
    const carnet = document.getElementById("editCarnetCom").value.trim();
    const telefono = document.getElementById("editTelCom").value.trim();

    if (!nombre || !carnet || !telefono) {
        alert("Complete todos los campos.");
        return;
    }

    comerciantes[indice] = { nombre, carnet, telefono };

    // Sincronizar nombre/datos en puestos, patentes y pagos conectados
    puestos.forEach(p => {
        if ((p.clienteNombre || "").trim().toLowerCase() === nombreAnterior.trim().toLowerCase()) {
            p.clienteNombre = nombre;
            p.clienteCarnet = carnet;
            p.clienteTelefono = telefono;
        }
    });
    patentes.forEach(pt => {
        if ((pt.comerciante || "").trim().toLowerCase() === nombreAnterior.trim().toLowerCase()) {
            pt.comerciante = nombre;
        }
    });
    pagos.forEach(pg => {
        if ((pg.nombre || "").trim().toLowerCase() === nombreAnterior.trim().toLowerCase()) {
            pg.nombre = nombre;
        }
    });

    guardarDatos();
    cancelarEdicionComerciante();
    actualizarLista();
    alert("Comerciante actualizado y conectado con sus registros.");
}

function cancelarEdicionComerciante() {
    const box = document.getElementById("formularioEditarComerciante");
    if (box) box.innerHTML = "";
}

function eliminarComerciante(indice) {
    const c = comerciantes[indice];
    if (!c) return;
    if (!confirm(`¿Eliminar al comerciante "${c.nombre}"?`)) return;

    comerciantes.splice(indice, 1);
    guardarDatos();
    actualizarLista();
}

function actualizarLista() {
    let lista = document.getElementById("listaComerciantes");
    if (!lista) return;

    lista.innerHTML = "";

    comerciantes.forEach((c, idx) => {
        lista.innerHTML += `
            <tr>
                <td>${escaparHTML(c.nombre)}</td>
                <td>${escaparHTML(c.carnet)}</td>
                <td>${escaparHTML(c.telefono)}</td>
                <td>
                    <button type="button" class="btn-editar" onclick="editarComerciante(${idx})">Editar</button>
                    <button type="button" class="btn-eliminar" onclick="eliminarComerciante(${idx})">Eliminar</button>
                </td>
            </tr>
        `;
    });
}

// =====================================================
// PUESTOS Y FERIAS (CON RUBRO, LIMITE DE FERIAS, QR, EDITAR Y ELIMINAR)
// =====================================================
function mostrarPuestos() {
    document.getElementById("contenido").innerHTML = `
        <h2>Registro y Adjudicación de Puestos y Ferias</h2>
        <p>Control de límites por feria (Jueves: 400, Domingo: 1000, Martes: 650), rubro comercial, datos del cliente y credencial QR cifrada.</p>

        <h3>Límite de puestos por feria</h3>
        ${renderizarTarjetasFeriasHTML(true)}

        <div class="formulario-puesto-grid">
            <input id="numeroPuesto" placeholder="Número de puesto (Ej. P-15)">
            <select id="feriaPuesto">
                <option value="">Mercado / Espacio permanente</option>
                <option value="Feria del Jueves">Feria del Jueves (Límite: ${limitesFeria["Feria del Jueves"]})</option>
                <option value="Feria del Domingo">Feria del Domingo (Límite: ${limitesFeria["Feria del Domingo"]})</option>
                <option value="Feria del Martes">Feria del Martes (Límite: ${limitesFeria["Feria del Martes"]})</option>
            </select>
            <input id="nombreMercado" placeholder="Nombre del mercado o sector (Ej. Mercado Central)">
            <input id="rubro" placeholder="Rubro comercial (Ej. Abarrotes, Ropa, Alimentos)">

            <input id="clientePuesto" list="opcionesComerciantes" placeholder="Nombre del cliente / comprador">
            <datalist id="opcionesComerciantes">
                ${comerciantes.map(c => `<option value="${escaparHTML(c.nombre)}">`).join("")}
            </datalist>
            <input id="carnetClientePuesto" placeholder="Carnet (CI) del cliente">
            <input id="telefonoClientePuesto" placeholder="Teléfono del cliente">

            <input id="patentePuesto" placeholder="N° de Patente / Registro (Ej. PAT-015)">
            <input type="number" id="costoTotalPuesto" min="0" step="0.01" placeholder="Costo total del puesto (Bs)">
            <input type="number" id="pagoInicialPuesto" min="0" step="0.01" placeholder="Monto pagado inicial (Bs)">

            <button type="button" onclick="registrarPuesto()">Completar Registro y Generar QR</button>
        </div>

        <div id="formularioEditarPuesto"></div>
        <div id="contenedorCredencialQR"></div>

        <h3>Lista de puestos registrados</h3>

        <div class="tabla-responsive">
            <table border="1" cellpadding="10">
                <thead>
                    <tr>
                        <th>Puesto</th>
                        <th>Feria / Mercado</th>
                        <th>Rubro</th>
                        <th>Cliente Titular</th>
                        <th>Pagado</th>
                        <th>Falta</th>
                        <th>Acciones y QR</th>
                    </tr>
                </thead>
                <tbody id="listaPuestos"></tbody>
            </table>
        </div>
    `;
    actualizarPuestos();
}

function registrarPuesto() {
    let numero = document.getElementById("numeroPuesto").value.trim();
    let feria = document.getElementById("feriaPuesto").value;
    let mercado = document.getElementById("nombreMercado").value.trim();
    let rubro = document.getElementById("rubro").value.trim();
    let clienteNombre = document.getElementById("clientePuesto").value.trim();
    let clienteCarnet = document.getElementById("carnetClientePuesto").value.trim();
    let clienteTelefono = document.getElementById("telefonoClientePuesto").value.trim();
    let patenteNumero = document.getElementById("patentePuesto").value.trim();
    let costoTotal = Number(document.getElementById("costoTotalPuesto").value) || 0;
    let pagoInicial = Number(document.getElementById("pagoInicialPuesto").value) || 0;

    if (!numero || !mercado || !rubro || !clienteNombre) {
        alert("Complete al menos el número de puesto, mercado/sector, rubro y nombre del cliente.");
        return;
    }

    if (feria) {
        const cupo = obtenerCupoFeria(feria);
        if (cupo.limite !== null && cupo.ocupados >= cupo.limite) {
            alert(`Se alcanzó el límite máximo de ${cupo.limite} puestos para ${feria}.`);
            return;
        }
    }

    if (pagoInicial > costoTotal && costoTotal > 0) {
        alert("El monto pagado inicial no puede ser mayor al costo total del puesto.");
        return;
    }

    const existeComerciante = comerciantes.some(
        c => (c.nombre || "").trim().toLowerCase() === clienteNombre.toLowerCase()
    );
    if (!existeComerciante) {
        comerciantes.push({
            nombre: clienteNombre,
            carnet: clienteCarnet || "S/N",
            telefono: clienteTelefono || "S/N"
        });
    }

    const hoyISO = new Date().toISOString().slice(0, 10);
    if (pagoInicial > 0) {
        pagos.push({
            nombre: clienteNombre,
            patente: patenteNumero || numero,
            monto: pagoInicial,
            fecha: hoyISO,
            metodo: "Adjudicación de puesto",
            registradoPor: usuarioActivo || "admin"
        });
    }

    if (patenteNumero) {
        const existePatente = patentes.some(
            pt => (pt.numero || "").trim().toLowerCase() === patenteNumero.toLowerCase()
        );
        if (!existePatente) {
            const unAnio = new Date();
            unAnio.setFullYear(unAnio.getFullYear() + 1);
            patentes.push({
                numero: patenteNumero,
                comerciante: clienteNombre,
                puesto: numero,
                fecha: unAnio.toISOString().slice(0, 10)
            });
        }
    }

    const nuevoPuesto = {
        numero,
        feria,
        mercado,
        rubro,
        estado: "Ocupado",
        clienteNombre,
        clienteCarnet,
        clienteTelefono,
        patenteNumero,
        costoTotal,
        pagoInicial
    };

    puestos.push(nuevoPuesto);
    guardarDatos();
    mostrarPuestos();
    mostrarCredencialQRPuesto(puestos.length - 1);
}

function editarPuesto(indice) {
    const p = puestos[indice];
    if (!p) return;

    document.getElementById("formularioEditarPuesto").innerHTML = `
        <div class="caja-edicion">
            <h3>Editando puesto ${escaparHTML(p.numero)}</h3>
            <input id="editNumPuesto" value="${escaparHTML(p.numero)}" placeholder="Número de puesto">
            <select id="editFeriaPuesto">
                <option value="" ${!p.feria ? "selected" : ""}>Mercado / Espacio permanente</option>
                <option value="Feria del Jueves" ${p.feria === "Feria del Jueves" ? "selected" : ""}>Feria del Jueves</option>
                <option value="Feria del Domingo" ${p.feria === "Feria del Domingo" ? "selected" : ""}>Feria del Domingo</option>
                <option value="Feria del Martes" ${p.feria === "Feria del Martes" ? "selected" : ""}>Feria del Martes</option>
            </select>
            <input id="editMercadoPuesto" value="${escaparHTML(p.mercado)}" placeholder="Mercado">
            <input id="editRubroPuesto" value="${escaparHTML(p.rubro)}" placeholder="Rubro">
            <input id="editClientePuesto" value="${escaparHTML(p.clienteNombre || "")}" placeholder="Cliente titular">
            <input id="editCarnetPuesto" value="${escaparHTML(p.clienteCarnet || "")}" placeholder="CI del cliente">
            <input id="editTelPuesto" value="${escaparHTML(p.clienteTelefono || "")}" placeholder="Teléfono">
            <input id="editPatentePuesto" value="${escaparHTML(p.patenteNumero || "")}" placeholder="N° Patente">
            <input type="number" id="editCostoPuesto" step="0.01" value="${Number(p.costoTotal) || 0}" placeholder="Costo total (Bs)">
            <button type="button" class="btn-guardar" onclick="guardarEdicionPuesto(${indice})">Guardar cambios</button>
            <button type="button" class="btn-cancelar" onclick="cancelarEdicionPuesto()">Cancelar</button>
        </div>
    `;
}

function guardarEdicionPuesto(indice) {
    const p = puestos[indice];
    if (!p) return;

    const numero = document.getElementById("editNumPuesto").value.trim();
    const feria = document.getElementById("editFeriaPuesto").value;
    const mercado = document.getElementById("editMercadoPuesto").value.trim();
    const rubro = document.getElementById("editRubroPuesto").value.trim();
    const clienteNombre = document.getElementById("editClientePuesto").value.trim();
    const clienteCarnet = document.getElementById("editCarnetPuesto").value.trim();
    const clienteTelefono = document.getElementById("editTelPuesto").value.trim();
    const patenteNumero = document.getElementById("editPatentePuesto").value.trim();
    const costoTotal = Number(document.getElementById("editCostoPuesto").value) || 0;

    if (!numero || !mercado || !rubro) {
        alert("Número, mercado y rubro son obligatorios.");
        return;
    }

    if (feria && feria !== p.feria) {
        const cupo = obtenerCupoFeria(feria);
        if (cupo.limite !== null && cupo.ocupados >= cupo.limite) {
            alert(`No hay cupos disponibles en ${feria} (límite: ${cupo.limite}).`);
            return;
        }
    }

    puestos[indice] = {
        ...p,
        numero,
        feria,
        mercado,
        rubro,
        clienteNombre,
        clienteCarnet,
        clienteTelefono,
        patenteNumero,
        costoTotal
    };

    guardarDatos();
    mostrarPuestos();
    alert("Datos del puesto actualizados.");
}

function cancelarEdicionPuesto() {
    const box = document.getElementById("formularioEditarPuesto");
    if (box) box.innerHTML = "";
}

function eliminarPuesto(indice) {
    const p = puestos[indice];
    if (!p) return;
    if (!confirm(`¿Eliminar el puesto "${p.numero}"?`)) return;

    puestos.splice(indice, 1);
    guardarDatos();
    mostrarPuestos();
}

function mostrarCredencialQRPuesto(indice) {
    const puesto = puestos[indice];
    if (!puesto) return;

    const contenedor = document.getElementById("contenedorCredencialQR");
    if (!contenedor) return;

    const fin = calcularEstadoFinancieroPuesto(puesto);
    const payloadCifrado = construirPayloadQRProtegido(puesto);

    contenedor.innerHTML = `
        <div class="tarjeta-qr-credencial" id="tarjetaImprimirQR">
            <h3>CREDENCIAL MUNICIPAL DE PUESTO</h3>
            <p><strong>${escaparHTML(puesto.feria ? puesto.feria + " — " + puesto.mercado : puesto.mercado)}</strong> | <strong>Puesto:</strong> ${escaparHTML(puesto.numero)}</p>
            <div id="codigoQRGenerado" class="contenedor-codigo-qr"></div>
            <p style="font-size:12px; color:#526779; margin:4px 0 10px;">
                QR cifrado — Lectura exclusiva mediante el escáner oficial del Inspector Municipal.
            </p>
            <div class="resumen-credencial">
                <div><strong>Titular:</strong> ${escaparHTML(puesto.clienteNombre || "Sin asignar")}</div>
                <div><strong>CI:</strong> ${escaparHTML(puesto.clienteCarnet || "N/R")} | <strong>Rubro:</strong> ${escaparHTML(puesto.rubro)}</div>
                <div><strong>Patente:</strong> ${escaparHTML(puesto.patenteNumero || "Sin patente")}</div>
                <div><strong>Costo total:</strong> Bs ${fin.costoTotal.toFixed(2)}</div>
                <div><strong>Pagado:</strong> Bs ${fin.totalPagado.toFixed(2)} | <strong>Falta:</strong> Bs ${fin.saldoPendiente.toFixed(2)}</div>
            </div>
            <div class="botones-qr no-imprimir">
                <button type="button" onclick="window.print()">Imprimir Credencial QR</button>
                <button type="button" onclick="copiarCodigoQR(${indice})" style="background:#526779;">Copiar código cifrado</button>
            </div>
        </div>
    `;

    const cajaQR = document.getElementById("codigoQRGenerado");
    if (typeof QRCode !== "undefined" && cajaQR) {
        new QRCode(cajaQR, {
            text: payloadCifrado,
            width: 210,
            height: 210,
            colorDark: "#123b5d",
            colorLight: "#ffffff",
            correctLevel: QRCode.CorrectLevel.M
        });
    } else if (cajaQR) {
        cajaQR.innerHTML = `<p style="color:#c74343;">No se pudo cargar la librería QR (requiere conexión a internet).</p>`;
    }

    contenedor.scrollIntoView({ behavior: "smooth" });
}

function copiarCodigoQR(indice) {
    const puesto = puestos[indice];
    if (!puesto) return;
    const codigo = construirPayloadQRProtegido(puesto);
    if (navigator.clipboard) {
        navigator.clipboard.writeText(codigo)
            .then(() => alert("Código cifrado del QR copiado al portapapeles."))
            .catch(() => prompt("Copia este código cifrado:", codigo));
    } else {
        prompt("Copia este código cifrado:", codigo);
    }
}

function actualizarPuestos() {
    let lista = document.getElementById("listaPuestos");
    if (!lista) return;

    lista.innerHTML = "";

    puestos.forEach((p, idx) => {
        const fin = calcularEstadoFinancieroPuesto(p);
        lista.innerHTML += `
            <tr>
                <td>${escaparHTML(p.numero)}</td>
                <td>${escaparHTML(p.feria ? p.feria + " (" + p.mercado + ")" : p.mercado)}</td>
                <td>${escaparHTML(p.rubro)}</td>
                <td>${escaparHTML(p.clienteNombre || "Disponible")}</td>
                <td>Bs ${fin.totalPagado.toFixed(2)}</td>
                <td>Bs ${fin.saldoPendiente.toFixed(2)}</td>
                <td>
                    <button type="button" class="btn-qr-tabla" onclick="mostrarCredencialQRPuesto(${idx})">Ver QR</button>
                    <button type="button" class="btn-editar" onclick="editarPuesto(${idx})">Editar</button>
                    <button type="button" class="btn-eliminar" onclick="eliminarPuesto(${idx})">Eliminar</button>
                </td>
            </tr>
        `;
    });
}

// =====================================================
// PATENTES (CON EDITAR Y ELIMINAR)
// =====================================================
function mostrarPatentes() {
    document.getElementById("contenido").innerHTML = `
        <h2>Registro y control de patentes</h2>

        <input id="numeroPatente" placeholder="Número de patente">
        <input id="comerciantePatente" list="listaComPat" placeholder="Nombre del comerciante">
        <datalist id="listaComPat">
            ${comerciantes.map(c => `<option value="${escaparHTML(c.nombre)}">`).join("")}
        </datalist>
        <input id="puestoPatente" list="listaPuePat" placeholder="Número de puesto">
        <datalist id="listaPuePat">
            ${puestos.map(p => `<option value="${escaparHTML(p.numero)}">`).join("")}
        </datalist>

        <label>Fecha de vencimiento:</label>
        <input type="date" id="fechaVencimiento">

        <button type="button" onclick="registrarPatente()">Registrar patente</button>

        <div id="formularioEditarPatente"></div>

        <h3>Lista de patentes</h3>

        <div class="tabla-responsive">
            <table border="1" cellpadding="10">
                <thead>
                    <tr>
                        <th>Número</th>
                        <th>Comerciante</th>
                        <th>Puesto</th>
                        <th>Vencimiento</th>
                        <th>Estado</th>
                        <th>Acciones</th>
                    </tr>
                </thead>
                <tbody id="listaPatentes"></tbody>
            </table>
        </div>
    `;
    actualizarPatentes();
}

function registrarPatente() {
    let numero = document.getElementById("numeroPatente").value.trim();
    let comerciante = document.getElementById("comerciantePatente").value.trim();
    let puesto = document.getElementById("puestoPatente").value.trim();
    let fecha = document.getElementById("fechaVencimiento").value;

    if (!numero || !comerciante || !puesto || !fecha) {
        alert("Complete todos los campos");
        return;
    }

    patentes.push({ numero, comerciante, puesto, fecha });
    guardarDatos();
    actualizarPatentes();

    document.getElementById("numeroPatente").value = "";
    document.getElementById("comerciantePatente").value = "";
    document.getElementById("puestoPatente").value = "";
    document.getElementById("fechaVencimiento").value = "";

    alert("Patente registrada");
}

function editarPatente(indice) {
    const pt = patentes[indice];
    if (!pt) return;

    document.getElementById("formularioEditarPatente").innerHTML = `
        <div class="caja-edicion">
            <h3>Editando patente ${escaparHTML(pt.numero)}</h3>
            <input id="editNumPat" value="${escaparHTML(pt.numero)}" placeholder="Número de patente">
            <input id="editComPat" value="${escaparHTML(pt.comerciante)}" placeholder="Comerciante">
            <input id="editPuePat" value="${escaparHTML(pt.puesto)}" placeholder="Puesto">
            <input type="date" id="editFecPat" value="${escaparHTML(pt.fecha)}">
            <button type="button" class="btn-guardar" onclick="guardarEdicionPatente(${indice})">Guardar cambios</button>
            <button type="button" class="btn-cancelar" onclick="cancelarEdicionPatente()">Cancelar</button>
        </div>
    `;
}

function guardarEdicionPatente(indice) {
    const numero = document.getElementById("editNumPat").value.trim();
    const comerciante = document.getElementById("editComPat").value.trim();
    const puesto = document.getElementById("editPuePat").value.trim();
    const fecha = document.getElementById("editFecPat").value;

    if (!numero || !comerciante || !puesto || !fecha) {
        alert("Complete todos los campos.");
        return;
    }

    patentes[indice] = { numero, comerciante, puesto, fecha };
    guardarDatos();
    cancelarEdicionPatente();
    actualizarPatentes();
    alert("Patente actualizada.");
}

function cancelarEdicionPatente() {
    const box = document.getElementById("formularioEditarPatente");
    if (box) box.innerHTML = "";
}

function eliminarPatente(indice) {
    const pt = patentes[indice];
    if (!pt) return;
    if (!confirm(`¿Eliminar la patente "${pt.numero}"?`)) return;

    patentes.splice(indice, 1);
    guardarDatos();
    actualizarPatentes();
}

function actualizarPatentes() {
    let lista = document.getElementById("listaPatentes");
    if (!lista) return;

    lista.innerHTML = "";

    let hoy = new Date();
    hoy.setHours(0, 0, 0, 0);

    patentes.forEach((p, idx) => {
        let vencimiento = new Date(p.fecha + "T00:00:00");
        let estado = vencimiento < hoy ? "Vencida" : "Vigente";

        lista.innerHTML += `
            <tr>
                <td>${escaparHTML(p.numero)}</td>
                <td>${escaparHTML(p.comerciante)}</td>
                <td>${escaparHTML(p.puesto)}</td>
                <td>${escaparHTML(p.fecha)}</td>
                <td>${estado}</td>
                <td>
                    <button type="button" class="btn-editar" onclick="editarPatente(${idx})">Editar</button>
                    <button type="button" class="btn-eliminar" onclick="eliminarPatente(${idx})">Eliminar</button>
                </td>
            </tr>
        `;
    });
}

// =====================================================
// PAGOS DEL ADMINISTRADOR (CON EDITAR Y ELIMINAR)
// =====================================================
function mostrarPagos() {
    document.getElementById("contenido").innerHTML = `
        <h2>Registro y control de pagos</h2>

        <input id="nombrePago" placeholder="Nombre del comerciante">
        <input id="patentePago" placeholder="Número de patente o puesto">
        <input type="number" id="montoPago" step="0.01" placeholder="Monto en Bs">

        <label>Fecha de pago:</label>
        <input type="date" id="fechaPago">

        <button type="button" onclick="registrarPago()">Registrar pago</button>

        <div id="formularioEditarPago"></div>

        <h3>Historial de pagos</h3>

        <div class="tabla-responsive">
            <table border="1" cellpadding="10">
                <thead>
                    <tr>
                        <th>Comerciante</th>
                        <th>Patente / Puesto</th>
                        <th>Monto</th>
                        <th>Fecha</th>
                        <th>Acciones</th>
                    </tr>
                </thead>
                <tbody id="listaPagos"></tbody>
            </table>
        </div>

        <h3 id="totalPagos">Total recaudado: Bs 0.00</h3>
    `;
    actualizarPagos();
}

function registrarPago() {
    let nombre = document.getElementById("nombrePago").value.trim();
    let patente = document.getElementById("patentePago").value.trim();
    let monto = Number(document.getElementById("montoPago").value);
    let fecha = document.getElementById("fechaPago").value;

    if (!nombre || !patente || monto <= 0 || !fecha) {
        alert("Complete todos los campos correctamente");
        return;
    }

    pagos.push({
        nombre,
        patente,
        monto,
        fecha,
        metodo: "Administración",
        registradoPor: usuarioActivo || "admin"
    });
    guardarDatos();
    actualizarPagos();

    document.getElementById("nombrePago").value = "";
    document.getElementById("patentePago").value = "";
    document.getElementById("montoPago").value = "";
    document.getElementById("fechaPago").value = "";

    alert("Pago registrado.");
}

function editarPago(indice) {
    const pg = pagos[indice];
    if (!pg) return;

    document.getElementById("formularioEditarPago").innerHTML = `
        <div class="caja-edicion">
            <h3>Editando pago de ${escaparHTML(pg.nombre)}</h3>
            <input id="editNomPago" value="${escaparHTML(pg.nombre)}" placeholder="Comerciante">
            <input id="editPatPago" value="${escaparHTML(pg.patente)}" placeholder="Patente / Puesto">
            <input type="number" step="0.01" id="editMonPago" value="${Number(pg.monto) || 0}" placeholder="Monto (Bs)">
            <input type="date" id="editFecPago" value="${escaparHTML(pg.fecha)}">
            <button type="button" class="btn-guardar" onclick="guardarEdicionPago(${indice})">Guardar cambios</button>
            <button type="button" class="btn-cancelar" onclick="cancelarEdicionPago()">Cancelar</button>
        </div>
    `;
}

function guardarEdicionPago(indice) {
    const pg = pagos[indice];
    if (!pg) return;

    const nombre = document.getElementById("editNomPago").value.trim();
    const patente = document.getElementById("editPatPago").value.trim();
    const monto = Number(document.getElementById("editMonPago").value);
    const fecha = document.getElementById("editFecPago").value;

    if (!nombre || !patente || !Number.isFinite(monto) || monto <= 0 || !fecha) {
        alert("Complete los campos con valores válidos.");
        return;
    }

    pagos[indice] = { ...pg, nombre, patente, monto, fecha };
    guardarDatos();
    cancelarEdicionPago();
    actualizarPagos();
    alert("Pago actualizado.");
}

function cancelarEdicionPago() {
    const box = document.getElementById("formularioEditarPago");
    if (box) box.innerHTML = "";
}

function eliminarPago(indice) {
    const pg = pagos[indice];
    if (!pg) return;
    if (!confirm(`¿Eliminar el registro de pago de Bs ${(Number(pg.monto) || 0).toFixed(2)} de "${pg.nombre}"?`)) return;

    pagos.splice(indice, 1);
    guardarDatos();
    actualizarPagos();
}

function actualizarPagos() {
    let lista = document.getElementById("listaPagos");
    if (!lista) return;

    lista.innerHTML = "";
    let total = 0;

    pagos.forEach((p, idx) => {
        const montoNum = Number(p.monto) || 0;
        total += montoNum;

        lista.innerHTML += `
            <tr>
                <td>${escaparHTML(p.nombre)}</td>
                <td>${escaparHTML(p.patente)}</td>
                <td>Bs ${montoNum.toFixed(2)}</td>
                <td>${escaparHTML(p.fecha)}</td>
                <td>
                    <button type="button" class="btn-editar" onclick="editarPago(${idx})">Editar</button>
                    <button type="button" class="btn-eliminar" onclick="eliminarPago(${idx})">Eliminar</button>
                </td>
            </tr>
        `;
    });

    document.getElementById("totalPagos").innerText =
        "Total recaudado: Bs " + total.toFixed(2);
}

// =====================================================
// REPORTES DE CLIENTES (CONECTADO CON CLIENTE, ENCARGADO DE REPORTES Y ADMIN)
// =====================================================
function mostrarReportesAdmin() {
    mostrarPanelReportes("admin");
}

function mostrarPanelReportes(rolVista) {
    const contenedor = rolVista === "admin"
        ? document.getElementById("contenido")
        : document.getElementById("contenidoReportes");
    if (!contenedor) return;

    contenedor.innerHTML = `
        <h2>Reportes de Clientes / Ciudadanos</h2>
        <p>${rolVista === "admin"
            ? "Supervisión general de reportes enviados desde el portal del cliente."
            : "Gestiona, actualiza el estado y responde los reportes enviados por los clientes."
        }</p>

        <div class="estadisticas">
            <div class="tarjeta">
                <h3>Total reportes</h3>
                <h1>${reportesCiudadanos.length}</h1>
            </div>
            <div class="tarjeta">
                <h3>Pendientes / En proceso</h3>
                <h1>${reportesCiudadanos.filter(r => r.estado !== "Resuelto").length}</h1>
            </div>
            <div class="tarjeta">
                <h3>Resueltos</h3>
                <h1>${reportesCiudadanos.filter(r => r.estado === "Resuelto").length}</h1>
            </div>
        </div>

        <div class="tabla-responsive">
            <table>
                <thead>
                    <tr>
                        <th>Código</th>
                        <th>Cliente</th>
                        <th>Lugar</th>
                        <th>Tipo</th>
                        <th>Descripción</th>
                        <th>Fecha</th>
                        <th>Estado</th>
                        <th>Respuesta / Acción</th>
                        <th>Acciones</th>
                    </tr>
                </thead>
                <tbody id="cuerpoTablaReportes"></tbody>
            </table>
        </div>
    `;

    const tbody = document.getElementById("cuerpoTablaReportes");
    if (reportesCiudadanos.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9">No hay reportes enviados por clientes todavía.</td></tr>`;
        return;
    }

    tbody.innerHTML = reportesCiudadanos.map((rep, idx) => {
        const badgeClase = rep.estado === "Resuelto" ? "badge-resuelto" : "badge-pendiente";
        return `
            <tr>
                <td><strong>${escaparHTML(rep.codigo)}</strong></td>
                <td>${escaparHTML(rep.nombre || "Anónimo")}</td>
                <td>${escaparHTML(rep.lugar || "-")}</td>
                <td>${escaparHTML(rep.tipo)}</td>
                <td>${escaparHTML(rep.detalle)}</td>
                <td>${escaparHTML(rep.fecha)}</td>
                <td><span class="badge-estado ${badgeClase}">${escaparHTML(rep.estado)}</span></td>
                <td>
                    <div>${escaparHTML(rep.respuesta || "Sin respuesta aún")}</div>
                    <select id="estRep_${idx}" style="margin-top:6px; padding:6px;">
                        <option value="Pendiente" ${rep.estado === "Pendiente" ? "selected" : ""}>Pendiente</option>
                        <option value="En proceso" ${rep.estado === "En proceso" ? "selected" : ""}>En proceso</option>
                        <option value="Resuelto" ${rep.estado === "Resuelto" ? "selected" : ""}>Resuelto</option>
                    </select>
                    <input type="text" id="resRep_${idx}" value="${escaparHTML(rep.respuesta || "")}" placeholder="Respuesta al reporte" style="padding:6px; width:160px;">
                    <button type="button" class="btn-guardar" onclick="actualizarEstadoReporte(${idx}, '${rolVista}')">Actualizar</button>
                </td>
                <td>
                    <button type="button" class="btn-eliminar" onclick="eliminarReporte(${idx}, '${rolVista}')">Eliminar</button>
                </td>
            </tr>
        `;
    }).join("");
}

function actualizarEstadoReporte(indice, rolVista) {
    const rep = reportesCiudadanos[indice];
    if (!rep) return;

    const nuevoEstado = document.getElementById(`estRep_${indice}`)?.value || rep.estado;
    const nuevaRespuesta = document.getElementById(`resRep_${indice}`)?.value.trim() || "";

    reportesCiudadanos[indice] = {
        ...rep,
        estado: nuevoEstado,
        respuesta: nuevaRespuesta
    };

    guardarDatos();
    actualizarContadoresNavAdmin();
    mostrarPanelReportes(rolVista);
    alert("Reporte actualizado.");
}

function eliminarReporte(indice, rolVista) {
    const rep = reportesCiudadanos[indice];
    if (!rep) return;
    if (!confirm(`¿Eliminar el reporte "${rep.codigo}"?`)) return;

    reportesCiudadanos.splice(indice, 1);
    guardarDatos();
    actualizarContadoresNavAdmin();
    mostrarPanelReportes(rolVista);
}

// =====================================================
// SOLICITUDES DEL SECRETARIO MUNICIPAL (CONECTADO CON CLIENTE Y ADMIN)
// =====================================================
function mostrarSolicitudesAdmin() {
    mostrarPanelSolicitudes("admin");
}

function mostrarPanelSolicitudes(rolVista) {
    const contenedor = rolVista === "admin"
        ? document.getElementById("contenido")
        : document.getElementById("contenidoSecretario");
    if (!contenedor) return;

    contenedor.innerHTML = `
        <h2>Solicitudes de Secretaría Municipal</h2>
        <p>${rolVista === "admin"
            ? "Vista consolidada de solicitudes recibidas por Secretaría Municipal."
            : "Revisa, aprueba, observa o responde las solicitudes enviadas por los ciudadanos."
        }</p>

        <div class="estadisticas">
            <div class="tarjeta">
                <h3>Total solicitudes</h3>
                <h1>${solicitudesSecretaria.length}</h1>
            </div>
            <div class="tarjeta">
                <h3>Pendientes de atención</h3>
                <h1>${solicitudesSecretaria.filter(s => s.estado === "Recibida" || s.estado === "En revisión").length}</h1>
            </div>
            <div class="tarjeta">
                <h3>Atendidas / Aprobadas</h3>
                <h1>${solicitudesSecretaria.filter(s => s.estado === "Aprobada" || s.estado === "Atendida").length}</h1>
            </div>
        </div>

        <div class="tabla-responsive">
            <table>
                <thead>
                    <tr>
                        <th>Código</th>
                        <th>Solicitante</th>
                        <th>Contacto</th>
                        <th>Tipo</th>
                        <th>Descripción</th>
                        <th>Fecha</th>
                        <th>Estado</th>
                        <th>Resolución Secretaría</th>
                        <th>Acciones</th>
                    </tr>
                </thead>
                <tbody id="cuerpoTablaSolicitudes"></tbody>
            </table>
        </div>
    `;

    const tbody = document.getElementById("cuerpoTablaSolicitudes");
    if (solicitudesSecretaria.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9">No hay solicitudes registradas todavía.</td></tr>`;
        return;
    }

    tbody.innerHTML = solicitudesSecretaria.map((sol, idx) => {
        const badgeClase = (sol.estado === "Aprobada" || sol.estado === "Atendida")
            ? "badge-aprobada"
            : (sol.estado === "Rechazada" ? "badge-rechazada" : "badge-proceso");
        return `
            <tr>
                <td><strong>${escaparHTML(sol.codigo)}</strong></td>
                <td>${escaparHTML(sol.nombre || "Ciudadano")}</td>
                <td>${escaparHTML(sol.contacto || "-")}</td>
                <td>${escaparHTML(sol.tipo)}</td>
                <td>${escaparHTML(sol.detalle)}</td>
                <td>${escaparHTML(sol.fecha)}</td>
                <td><span class="badge-estado ${badgeClase}">${escaparHTML(sol.estado)}</span></td>
                <td>
                    <div>${escaparHTML(sol.respuestaSecretaria || "Pendiente de dictamen")}</div>
                    <select id="estSol_${idx}" style="margin-top:6px; padding:6px;">
                        <option value="Recibida" ${sol.estado === "Recibida" ? "selected" : ""}>Recibida</option>
                        <option value="En revisión" ${sol.estado === "En revisión" ? "selected" : ""}>En revisión</option>
                        <option value="Aprobada" ${sol.estado === "Aprobada" ? "selected" : ""}>Aprobada</option>
                        <option value="Atendida" ${sol.estado === "Atendida" ? "selected" : ""}>Atendida</option>
                        <option value="Rechazada" ${sol.estado === "Rechazada" ? "selected" : ""}>Rechazada</option>
                    </select>
                    <input type="text" id="resSol_${idx}" value="${escaparHTML(sol.respuestaSecretaria || "")}" placeholder="Respuesta de secretaría" style="padding:6px; width:160px;">
                    <button type="button" class="btn-guardar" onclick="actualizarEstadoSolicitud(${idx}, '${rolVista}')">Guardar</button>
                </td>
                <td>
                    <button type="button" class="btn-eliminar" onclick="eliminarSolicitud(${idx}, '${rolVista}')">Eliminar</button>
                </td>
            </tr>
        `;
    }).join("");
}

function actualizarEstadoSolicitud(indice, rolVista) {
    const sol = solicitudesSecretaria[indice];
    if (!sol) return;

    const nuevoEstado = document.getElementById(`estSol_${indice}`)?.value || sol.estado;
    const nuevaRespuesta = document.getElementById(`resSol_${indice}`)?.value.trim() || "";

    solicitudesSecretaria[indice] = {
        ...sol,
        estado: nuevoEstado,
        respuestaSecretaria: nuevaRespuesta
    };

    guardarDatos();
    actualizarContadoresNavAdmin();
    mostrarPanelSolicitudes(rolVista);
    alert("Solicitud actualizada por Secretaría Municipal.");
}

function eliminarSolicitud(indice, rolVista) {
    const sol = solicitudesSecretaria[indice];
    if (!sol) return;
    if (!confirm(`¿Eliminar la solicitud "${sol.codigo}"?`)) return;

    solicitudesSecretaria.splice(indice, 1);
    guardarDatos();
    actualizarContadoresNavAdmin();
    mostrarPanelSolicitudes(rolVista);
}

// =====================================================
// ACCESO AL SISTEMA (ADMIN, CAJERO, INSPECTOR, REPORTES, SECRETARIO)
// =====================================================
function iniciarSesion() {
    let usuario = document.getElementById("usuario").value.trim().toLowerCase();
    let contrasena = document.getElementById("contrasena").value;

    document.getElementById("mensaje").innerText = "";

    if (usuario === "admin" && contrasena === "12345") {
        usuarioActivo = "admin";
        ocultarTodasLasPantallas();
        document.getElementById("sistema").style.display = "block";
        mostrarInicio();
        return;
    }

    if (usuario === "cajero" && contrasena === "caja123") {
        usuarioActivo = "cajero";
        ocultarTodasLasPantallas();
        document.getElementById("sistemaCajero").style.display = "block";
        mostrarCaja();
        return;
    }

    if (usuario === "inspector" && contrasena === "insp123") {
        usuarioActivo = "inspector";
        ocultarTodasLasPantallas();
        document.getElementById("sistemaInspector").style.display = "block";
        mostrarEscanerInspector();
        return;
    }

    if (usuario === "reportes" && contrasena === "rep123") {
        usuarioActivo = "reportes";
        ocultarTodasLasPantallas();
        document.getElementById("sistemaReportes").style.display = "block";
        mostrarPanelReportes("reportes");
        return;
    }

    if (usuario === "secretario" && contrasena === "sec123") {
        usuarioActivo = "secretario";
        ocultarTodasLasPantallas();
        document.getElementById("sistemaSecretario").style.display = "block";
        mostrarPanelSolicitudes("secretario");
        return;
    }

    document.getElementById("mensaje").innerText =
        "Usuario o contraseña incorrectos";
}

function ocultarTodasLasPantallas() {
    detenerCamaraInspector();
    document.getElementById("login").style.display = "none";
    document.getElementById("sistema").style.display = "none";
    document.getElementById("sistemaCajero").style.display = "none";
    document.getElementById("sistemaInspector").style.display = "none";
    document.getElementById("sistemaReportes").style.display = "none";
    document.getElementById("sistemaSecretario").style.display = "none";
    document.getElementById("sistemaCliente").style.display = "none";
}

function cerrarSesion() {
    ocultarTodasLasPantallas();
    usuarioActivo = "";
    document.getElementById("login").style.display = "flex";
    document.getElementById("usuario").value = "";
    document.getElementById("contrasena").value = "";
    document.getElementById("mensaje").innerText = "";
}

// =====================================================
// MAPA VISUAL DE PUESTOS (ADMIN)
// =====================================================
function mostrarMapaPuestos() {
    let contenido = document.getElementById("contenido");

    contenido.innerHTML = `
        <h2>Mapa de puestos municipales y ferias</h2>
        <p>Visualización y control de los puestos registrados (incluyendo rubro y feria).</p>

        <div class="leyenda-mapa">
            <span class="disponible">Disponible</span>
            <span class="ocupado">Ocupado</span>
            <span class="mantenimiento">Mantenimiento</span>
        </div>

        <div id="mapaPuestos" class="mapa-puestos"></div>

        <div id="detallePuesto" class="detalle-puesto">
            <p>Selecciona un puesto para consultar sus datos.</p>
        </div>
    `;

    dibujarMapa();
}

function dibujarMapa() {
    let mapa = document.getElementById("mapaPuestos");
    if (!mapa) return;

    mapa.innerHTML = "";

    if (puestos.length === 0) {
        mapa.innerHTML = `<p>No existen puestos registrados. Primero registra puestos en el módulo Puestos y Ferias.</p>`;
        return;
    }

    puestos.forEach((puesto, indice) => {
        if (!puesto.estado) puesto.estado = "Disponible";
        let clase = "puesto-disponible";
        if (puesto.estado === "Ocupado") clase = "puesto-ocupado";
        if (puesto.estado === "Mantenimiento") clase = "puesto-mantenimiento";

        mapa.innerHTML += `
            <button type="button" class="puesto-mapa ${clase}" onclick="verDetallePuesto(${indice})">
                <strong>Puesto ${escaparHTML(puesto.numero)}</strong>
                <small>${escaparHTML(puesto.rubro || "")}</small>
                <small>${escaparHTML(puesto.estado)}</small>
            </button>
        `;
    });

    guardarDatos();
}

function verDetallePuesto(indice) {
    let puesto = puestos[indice];
    const fin = calcularEstadoFinancieroPuesto(puesto);

    document.getElementById("detallePuesto").innerHTML = `
        <h3>Información del puesto</h3>
        <p><strong>Número:</strong> ${escaparHTML(puesto.numero)}</p>
        <p><strong>Feria / Espacio:</strong> ${escaparHTML(puesto.feria || "Permanente")}</p>
        <p><strong>Mercado:</strong> ${escaparHTML(puesto.mercado)}</p>
        <p><strong>Rubro:</strong> ${escaparHTML(puesto.rubro)}</p>
        <p><strong>Cliente titular:</strong> ${escaparHTML(puesto.clienteNombre || "Sin asignar")}</p>
        <p><strong>Pagado:</strong> Bs ${fin.totalPagado.toFixed(2)} | <strong>Falta:</strong> Bs ${fin.saldoPendiente.toFixed(2)}</p>
        <p><strong>Estado actual:</strong> ${escaparHTML(puesto.estado)}</p>

        <label>Cambiar estado:</label>
        <select id="nuevoEstado">
            <option value="Disponible">Disponible</option>
            <option value="Ocupado">Ocupado</option>
            <option value="Mantenimiento">Mantenimiento</option>
        </select>
        <button type="button" onclick="cambiarEstadoPuesto(${indice})">Actualizar estado</button>
    `;

    document.getElementById("nuevoEstado").value = puesto.estado;
}

function cambiarEstadoPuesto(indice) {
    let nuevoEstado = document.getElementById("nuevoEstado").value;
    puestos[indice].estado = nuevoEstado;
    guardarDatos();
    dibujarMapa();
    verDetallePuesto(indice);
    alert("Estado del puesto actualizado");
}

// =====================================================
// MODULO EXCLUSIVO DEL INSPECTOR MUNICIPAL
// =====================================================
function mostrarEscanerInspector() {
    if (usuarioActivo !== "inspector") return;
    detenerCamaraInspector();

    const contenido = document.getElementById("contenidoInspector");
    contenido.innerHTML = `
        <h2>Escáner Oficial de Inspección</h2>
        <div class="aviso-seguridad-qr">
            <strong>Modo de Seguridad Activo:</strong> Los códigos QR generados por el municipio están cifrados. Solo esta sesión autorizada de Inspector puede descifrar y mostrar los datos privados del comerciante y sus pagos.
        </div>

        <div class="panel-escaner-box">
            <h3>Escanear Credencial QR del Puesto</h3>
            <p>Apunta la cámara al código QR pegado en el puesto municipal.</p>

            <div class="botones-qr">
                <button type="button" class="btn-inspector-accion" onclick="iniciarCamaraInspector()">Activar Cámara Escáner</button>
                <button type="button" class="btn-inspector-secundario" onclick="detenerCamaraInspector()">Detener Cámara</button>
            </div>

            <div id="lectorCamaraQR"></div>
            <p id="estadoCamaraInspector" style="font-size:13px; color:#526779;"></p>

            <div class="caja-verificacion-alternativa">
                <label for="archivoQRInspector">O selecciona una foto/imagen del código QR:</label>
                <input type="file" id="archivoQRInspector" accept="image/*" onchange="escanearImagenQRInspector(event)">

                <label for="codigoManualInspector" style="margin-top:12px;">O pega el código cifrado (MUNI_QR::...):</label>
                <div class="fila-input-inspector">
                    <input type="text" id="codigoManualInspector" placeholder="Pega aquí el contenido leído del QR">
                    <button type="button" class="btn-inspector-accion" onclick="procesarCodigoManualInspector()">Verificar QR</button>
                </div>
            </div>
        </div>

        <div id="resultadoInspeccionInspector"></div>
    `;
}

function iniciarCamaraInspector() {
    if (usuarioActivo !== "inspector") {
        alert("Acceso no autorizado.");
        return;
    }

    const estadoEl = document.getElementById("estadoCamaraInspector");
    if (typeof Html5Qrcode === "undefined") {
        if (estadoEl) estadoEl.innerText = "La librería del escáner no cargó. Verifica tu conexión a internet.";
        return;
    }

    detenerCamaraInspector();
    escanerQRInstancia = new Html5Qrcode("lectorCamaraQR");
    if (estadoEl) estadoEl.innerText = "Solicitando permiso de cámara...";

    escanerQRInstancia.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (textoDecodificado) => {
            detenerCamaraInspector();
            if (estadoEl) estadoEl.innerText = "Código QR detectado correctamente.";
            procesarLecturaQRInspector(textoDecodificado);
        },
        () => {}
    ).catch(err => {
        console.error(err);
        if (estadoEl) {
            estadoEl.innerText = "No se pudo abrir la cámara (asegúrate de dar permisos o abrir en HTTPS/localhost). Puedes subir una imagen del QR abajo.";
        }
    });
}

function detenerCamaraInspector() {
    if (escanerQRInstancia) {
        try {
            escanerQRInstancia.stop().then(() => {
                escanerQRInstancia.clear();
                escanerQRInstancia = null;
            }).catch(() => {
                escanerQRInstancia = null;
            });
        } catch (e) {
            escanerQRInstancia = null;
        }
    }
}

function escanearImagenQRInspector(evento) {
    if (usuarioActivo !== "inspector") return;
    const archivo = evento.target.files && evento.target.files[0];
    if (!archivo) return;

    const estadoEl = document.getElementById("estadoCamaraInspector");
    if (typeof Html5Qrcode === "undefined") {
        alert("Librería de escaneo no disponible sin conexión.");
        return;
    }

    detenerCamaraInspector();
    const lectorArchivo = new Html5Qrcode("lectorCamaraQR");
    if (estadoEl) estadoEl.innerText = "Analizando imagen del QR...";

    lectorArchivo.scanFile(archivo, true)
        .then(textoDecodificado => {
            lectorArchivo.clear();
            if (estadoEl) estadoEl.innerText = "QR leído desde la imagen.";
            procesarLecturaQRInspector(textoDecodificado);
        })
        .catch(err => {
            console.error(err);
            if (estadoEl) estadoEl.innerText = "No se detectó un código QR válido en esa imagen.";
        });
}

function procesarCodigoManualInspector() {
    if (usuarioActivo !== "inspector") return;
    const texto = document.getElementById("codigoManualInspector")?.value || "";
    procesarLecturaQRInspector(texto);
}

function procesarLecturaQRInspector(textoCrudo) {
    if (usuarioActivo !== "inspector") {
        alert("Acceso denegado. Debe iniciar sesión como Inspector Municipal.");
        return;
    }

    const contenedor = document.getElementById("resultadoInspeccionInspector");
    if (!contenedor) return;

    try {
        const d = descifrarContenidoQR(textoCrudo);
        const puestoLocal = puestos.find(
            p => (p.numero || "").trim().toLowerCase() === (d.p || "").trim().toLowerCase()
        );

        let costoTotal = Number(d.tot) || 0;
        let totalPagado = Number(d.pag) || 0;
        let saldoPendiente = Number(d.fal) || 0;
        let historial = Array.isArray(d.reg) ? d.reg : [];
        let estadoPuesto = d.e;

        if (puestoLocal) {
            const finActual = calcularEstadoFinancieroPuesto(puestoLocal);
            costoTotal = finActual.costoTotal;
            totalPagado = finActual.totalPagado;
            saldoPendiente = finActual.saldoPendiente;
            estadoPuesto = puestoLocal.estado || estadoPuesto;
            if (finActual.pagosRelacionados.length > 0) {
                historial = finActual.pagosRelacionados.slice(-5).map(pg => ({
                    f: pg.fecha,
                    m: Number(pg.monto) || 0,
                    met: pg.metodo || "Efectivo"
                }));
            }
        }

        const estaSolvente = saldoPendiente <= 0;

        bitacoraInspecciones.unshift({
            puesto: d.p,
            mercado: d.f ? `${d.f} - ${d.m}` : d.m,
            titular: d.cn,
            estadoPago: estaSolvente ? "Solvente" : `Debe Bs ${saldoPendiente.toFixed(2)}`,
            fechaHora: new Date().toLocaleString("es-BO")
        });
        guardarDatos();

        const historialHTML = historial.length > 0
            ? `<table>
                <thead>
                    <tr>
                        <th>Fecha</th>
                        <th>Monto</th>
                        <th>Método</th>
                    </tr>
                </thead>
                <tbody>
                    ${historial.map(r => `
                        <tr>
                            <td>${escaparHTML(r.f)}</td>
                            <td>Bs ${(Number(r.m) || 0).toFixed(2)}</td>
                            <td>${escaparHTML(r.met)}</td>
                        </tr>
                    `).join("")}
                </tbody>
               </table>`
            : `<p class="nota-caja">Sin pagos adicionales registrados.</p>`;

        contenedor.innerHTML = `
            <div class="ficha-bloque" style="border-width:2px; background:#ffffff;">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                    <h2 style="margin:0; color:#8c2d19;">Puesto N° ${escaparHTML(d.p)} — ${escaparHTML(d.m)}</h2>
                    <span class="badge-estado ${estaSolvente ? "badge-solvente" : "badge-pendiente"}">
                        ${estaSolvente ? "AL DÍA / SOLVENTE" : "CON SALDO PENDIENTE"}
                    </span>
                </div>
                <p><strong>Rubro:</strong> ${escaparHTML(d.r)} | <strong>Feria/Espacio:</strong> ${escaparHTML(d.f || "Permanente")} | <strong>Estado:</strong> ${escaparHTML(estadoPuesto)}</p>

                <div class="ficha-bloque">
                    <h3>1. Datos del Cliente / Titular</h3>
                    <p><strong>Nombre completo:</strong> ${escaparHTML(d.cn)}</p>
                    <p><strong>Cédula de Identidad (CI):</strong> ${escaparHTML(d.cc)}</p>
                    <p><strong>Teléfono:</strong> ${escaparHTML(d.ct)}</p>
                </div>

                <div class="ficha-bloque">
                    <h3>2. Estado de Pagos del Puesto</h3>
                    <div class="ficha-grid">
                        <div class="caja-monto">
                            <span>Costo Total</span>
                            <strong>Bs ${costoTotal.toFixed(2)}</strong>
                        </div>
                        <div class="caja-monto pagado">
                            <span>Total Pagado</span>
                            <strong>Bs ${totalPagado.toFixed(2)}</strong>
                        </div>
                        <div class="caja-monto deuda">
                            <span>Lo que falta</span>
                            <strong>Bs ${saldoPendiente.toFixed(2)}</strong>
                        </div>
                    </div>
                </div>

                <div class="ficha-bloque">
                    <h3>3. Registros y Comprobantes</h3>
                    <p><strong>N° Patente / Registro:</strong> ${escaparHTML(d.pt)}</p>
                    <p><strong>Vencimiento de Patente:</strong> ${escaparHTML(d.pv)}</p>
                    <p><strong>Emisión de Credencial:</strong> ${escaparHTML(d.gen)}</p>
                    ${historialHTML}
                </div>
            </div>
        `;
        contenedor.scrollIntoView({ behavior: "smooth" });
    } catch (error) {
        console.error(error);
        contenedor.innerHTML = `
            <div class="ficha-bloque" style="border-left-color:#c74343; background:#fef2f2;">
                <h3 style="color:#c74343;">QR no válido o no autorizado</h3>
                <p>${escaparHTML(error.message || "El código escaneado no corresponde a una credencial oficial del mercado municipal.")}</p>
            </div>
        `;
    }
}

function mostrarConsultaPuestosInspector() {
    if (usuarioActivo !== "inspector") return;
    detenerCamaraInspector();

    const contenido = document.getElementById("contenidoInspector");
    contenido.innerHTML = `
        <h2>Puestos Registrados (Consulta de Fiscalización)</h2>
        <p>Vista de solo lectura. El inspector no puede modificar montos, patentes ni titulares.</p>
        <div class="tabla-responsive">
            <table>
                <thead>
                    <tr>
                        <th>N° Puesto</th>
                        <th>Feria / Mercado</th>
                        <th>Rubro</th>
                        <th>Titular</th>
                        <th>Estado</th>
                        <th>Pagado</th>
                        <th>Falta</th>
                    </tr>
                </thead>
                <tbody id="tablaPuestosInspector"></tbody>
            </table>
        </div>
    `;

    const tbody = document.getElementById("tablaPuestosInspector");
    if (puestos.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7">No hay puestos registrados en este navegador. Use el Escáner QR para leer credenciales impresas.</td></tr>`;
        return;
    }

    tbody.innerHTML = puestos.map(p => {
        const fin = calcularEstadoFinancieroPuesto(p);
        return `
            <tr>
                <td>${escaparHTML(p.numero)}</td>
                <td>${escaparHTML(p.feria ? p.feria + " (" + p.mercado + ")" : p.mercado)}</td>
                <td>${escaparHTML(p.rubro)}</td>
                <td>${escaparHTML(p.clienteNombre || "Sin asignar")}</td>
                <td>${escaparHTML(p.estado || "Disponible")}</td>
                <td>Bs ${fin.totalPagado.toFixed(2)}</td>
                <td>Bs ${fin.saldoPendiente.toFixed(2)}</td>
            </tr>
        `;
    }).join("");
}

function mostrarHistorialInspecciones() {
    if (usuarioActivo !== "inspector") return;
    detenerCamaraInspector();

    const contenido = document.getElementById("contenidoInspector");
    contenido.innerHTML = `
        <h2>Bitácora de Inspecciones Realizadas</h2>
        <p>Registro de los puestos escaneados durante el turno de inspección.</p>
        <div class="tabla-responsive">
            <table>
                <thead>
                    <tr>
                        <th>Fecha y Hora</th>
                        <th>Puesto</th>
                        <th>Mercado / Feria</th>
                        <th>Titular</th>
                        <th>Resultado</th>
                    </tr>
                </thead>
                <tbody id="tablaBitacoraInspector"></tbody>
            </table>
        </div>
    `;

    const tbody = document.getElementById("tablaBitacoraInspector");
    if (bitacoraInspecciones.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5">Aún no se han escaneado puestos en esta sesión.</td></tr>`;
        return;
    }

    tbody.innerHTML = bitacoraInspecciones.map(item => `
        <tr>
            <td>${escaparHTML(item.fechaHora)}</td>
            <td>${escaparHTML(item.puesto)}</td>
            <td>${escaparHTML(item.mercado)}</td>
            <td>${escaparHTML(item.titular)}</td>
            <td>${escaparHTML(item.estadoPago)}</td>
        </tr>
    `).join("");
}

// =====================================================
// MODULO DE CAJERO (SOLO LECTURA EN HISTORIAL)
// =====================================================
function mostrarCaja() {
    const contenido = document.getElementById("contenidoCajero");
    if (!contenido) return;

    contenido.innerHTML = `
        <h2>Registrar pago</h2>
        <p>Complete los datos para registrar el pago del comerciante.</p>

        <div class="formulario-caja">
            <label for="cajaNombre">Nombre del comerciante</label>
            <input id="cajaNombre" type="text" placeholder="Ej. Juan Pérez">

            <label for="cajaPatente">Número de patente o puesto</label>
            <input id="cajaPatente" type="text" placeholder="Ej. PAT-001 o P-15">

            <label for="cajaMonto">Monto recibido (Bs)</label>
            <input id="cajaMonto" type="number" min="0.01" step="0.01" placeholder="0.00">

            <label for="cajaMetodo">Forma de pago</label>
            <select id="cajaMetodo" onchange="alternarQRcaja()">
                <option value="Efectivo">Efectivo</option>
                <option value="QR (demostración)">Pago mediante QR (demostración)</option>
            </select>

            <section id="panelQRcaja" class="panel-qr-caja" style="display:none;">
                <h3>Escanea el QR de demostración</h3>
                <img src="qr_pago_demo.webp" alt="Código QR proporcionado para la demostración de pago">
                <p><strong>Uso académico:</strong> este QR se muestra como ejemplo. El sistema no verifica transferencias bancarias.</p>
            </section>

            <label for="cajaFecha">Fecha de pago</label>
            <input id="cajaFecha" type="date">

            <button type="button" onclick="registrarPagoCajero()">Registrar pago</button>
        </div>
        <p class="nota-caja">El registro se guardará en el historial general de pagos del sistema.</p>
    `;

    const fecha = document.getElementById("cajaFecha");
    if (fecha) fecha.value = new Date().toISOString().slice(0, 10);
}

function alternarQRcaja() {
    const metodo = document.getElementById("cajaMetodo");
    const panel = document.getElementById("panelQRcaja");
    if (metodo && panel) {
        panel.style.display = metodo.value === "QR (demostración)" ? "block" : "none";
    }
}

function registrarPagoCajero() {
    if (usuarioActivo !== "cajero") {
        alert("Acceso no autorizado.");
        return;
    }

    const nombre = document.getElementById("cajaNombre").value.trim();
    const patente = document.getElementById("cajaPatente").value.trim();
    const monto = Number(document.getElementById("cajaMonto").value);
    const fecha = document.getElementById("cajaFecha").value;

    if (!nombre || !patente || !fecha || !Number.isFinite(monto) || monto <= 0) {
        alert("Complete todos los campos con datos válidos.");
        return;
    }

    pagos.push({
        nombre,
        patente,
        monto,
        fecha,
        metodo: document.getElementById("cajaMetodo")?.value || "Efectivo",
        registradoPor: "cajero"
    });

    guardarDatos();
    alert("Pago registrado correctamente.");
    mostrarCaja();
}

function mostrarHistorialCajero() {
    if (usuarioActivo !== "cajero") return;

    const contenido = document.getElementById("contenidoCajero");
    contenido.innerHTML = `
        <h2>Historial de pagos</h2>
        <p>Consulta de los pagos registrados. Esta pantalla es de solo lectura.</p>
        <div class="tabla-responsive">
            <table>
                <thead>
                    <tr>
                        <th>Comerciante</th>
                        <th>Patente / Puesto</th>
                        <th>Monto</th>
                        <th>Fecha</th>
                        <th>Forma de pago</th>
                    </tr>
                </thead>
                <tbody id="listaPagosCajero"></tbody>
            </table>
        </div>
        <h3 id="totalPagosCajero">Total registrado: Bs 0.00</h3>
    `;

    const lista = document.getElementById("listaPagosCajero");
    let total = 0;

    if (pagos.length === 0) {
        lista.innerHTML = '<tr><td colspan="5">Todavía no hay pagos registrados.</td></tr>';
    } else {
        lista.innerHTML = pagos.map(p => {
            total += Number(p.monto) || 0;
            return `
                <tr>
                    <td>${escaparHTML(p.nombre)}</td>
                    <td>${escaparHTML(p.patente)}</td>
                    <td>Bs ${(Number(p.monto) || 0).toFixed(2)}</td>
                    <td>${escaparHTML(p.fecha)}</td>
                    <td>${escaparHTML(p.metodo || "No especificado")}</td>
                </tr>
            `;
        }).join("");
    }

    document.getElementById("totalPagosCajero").innerText =
        "Total registrado: Bs " + total.toFixed(2);
}

function escaparHTML(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, caracter => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[caracter]);
}

// =====================================================
// PORTAL PUBLICO DEL CLIENTE (CONECTA CON REPORTES Y SECRETARIA)
// =====================================================
function ingresarComoCliente() {
    usuarioActivo = "cliente";
    ocultarTodasLasPantallas();
    document.getElementById("sistemaCliente").style.display = "block";
    document.getElementById("mensaje").innerText = "";
    mostrarInicioCliente();
}

function mostrarInicioCliente() {
    if (usuarioActivo !== "cliente") return;

    const contenido = document.getElementById("contenidoCliente");
    const cupoJueves = obtenerCupoFeria("Feria del Jueves");
    const cupoDomingo = obtenerCupoFeria("Feria del Domingo");
    const cupoMartes = obtenerCupoFeria("Feria del Martes");
    const totalDisponibles = (cupoJueves.disponibles || 0) + (cupoDomingo.disponibles || 0) + (cupoMartes.disponibles || 0);

    contenido.innerHTML = `
        <h2>Bienvenido al portal ciudadano</h2>
        <p>Este espacio es de acceso libre. Consulta cupos de ferias y envía solicitudes a Secretaría Municipal o reportes al área de Reportes.</p>
        <div class="estadisticas">
            <div class="tarjeta tarjeta-cliente">
                <h3>Puestos registrados</h3>
                <h1>${puestos.length}</h1>
            </div>
            <div class="tarjeta tarjeta-cliente">
                <h3>Cupos disponibles en ferias</h3>
                <h1>${totalDisponibles}</h1>
            </div>
        </div>
        ${renderizarTarjetasFeriasHTML(false)}
        <div class="avisocliente">
            <strong>Importante:</strong> las solicitudes van directamente a <strong>Secretaría Municipal</strong> y los reportes van al <strong>área de Reportes</strong>. Aquí abajo puedes consultar el estado de lo que enviaste en este navegador.
        </div>
        <h3>¿Qué deseas hacer?</h3>
        <div class="acciones-cliente">
            <button type="button" onclick="mostrarPuestosCliente()">Consultar puestos y ferias</button>
            <button type="button" onclick="mostrarSolicitudesCliente()">Enviar solicitud (Secretaría)</button>
            <button type="button" onclick="mostrarReporteCliente()">Reportar problema (Reportes)</button>
        </div>
    `;
}

function mostrarPuestosCliente() {
    if (usuarioActivo !== "cliente") return;

    const contenido = document.getElementById("contenidoCliente");
    contenido.innerHTML = `
        <h2>Consulta pública de puestos y ferias</h2>
        ${renderizarTarjetasFeriasHTML(false)}
        <div class="tabla-responsive">
            <table>
                <thead>
                    <tr><th>Número</th><th>Feria / Espacio</th><th>Mercado</th><th>Rubro</th><th>Disponibilidad</th></tr>
                </thead>
                <tbody id="tablaPuestosCliente"></tbody>
            </table>
        </div>
        <p class="nota-caja">Se muestran datos generales y rubros. No se publica información privada de comerciantes.</p>
    `;

    const tabla = document.getElementById("tablaPuestosCliente");
    if (puestos.length === 0) {
        tabla.innerHTML = '<tr><td colspan="5">Todavía no hay puestos registrados.</td></tr>';
        return;
    }

    tabla.innerHTML = puestos.map(p => {
        const estado = p.estado || "Disponible";
        return `<tr>
            <td>${escaparHTML(p.numero)}</td>
            <td>${escaparHTML(p.feria || "Permanente")}</td>
            <td>${escaparHTML(p.mercado)}</td>
            <td>${escaparHTML(p.rubro)}</td>
            <td>${escaparHTML(estado)}</td>
        </tr>`;
    }).join("");
}

function crearCodigoSeguimiento(prefijo) {
    return prefijo + "-" + Date.now().toString().slice(-8);
}

function mostrarSolicitudesCliente() {
    if (usuarioActivo !== "cliente") return;

    document.getElementById("contenidoCliente").innerHTML = `
        <h2>Enviar solicitud a Secretaría Municipal</h2>
        <p>Completa el formulario para enviar una solicitud oficial a Secretaría Municipal.</p>
        <div class="formulario-caja formulario-cliente">
            <label for="solNombre">Nombre completo</label>
            <input id="solNombre" type="text" placeholder="Tu nombre">
            <label for="solContacto">Teléfono o correo de contacto (opcional)</label>
            <input id="solContacto" type="text" placeholder="Dato de contacto">
            <label for="solTipo">Tipo de solicitud</label>
            <select id="solTipo">
                <option value="Solicitud de puesto en feria">Solicitud de puesto en feria</option>
                <option value="Trámite de patente">Trámite de patente</option>
                <option value="Cambio de rubro o titular">Cambio de rubro o titular</option>
                <option value="Consulta administrativa">Consulta administrativa</option>
            </select>
            <label for="solDetalle">Descripción de la solicitud</label>
            <textarea id="solDetalle" rows="4" placeholder="Describe brevemente tu solicitud"></textarea>
            <button type="button" onclick="registrarSolicitudCliente()">Enviar a Secretaría Municipal</button>
        </div>
        <div id="resultadoSolicitud"></div>

        <h3>Tus solicitudes enviadas a Secretaría</h3>
        <div class="tabla-responsive">
            <table>
                <thead>
                    <tr><th>Código</th><th>Tipo</th><th>Descripción</th><th>Estado</th><th>Respuesta Secretaría</th></tr>
                </thead>
                <tbody>
                    ${solicitudesSecretaria.length === 0
                        ? `<tr><td colspan="5">Aún no enviaste solicitudes.</td></tr>`
                        : solicitudesSecretaria.map(s => `
                            <tr>
                                <td>${escaparHTML(s.codigo)}</td>
                                <td>${escaparHTML(s.tipo)}</td>
                                <td>${escaparHTML(s.detalle)}</td>
                                <td>${escaparHTML(s.estado)}</td>
                                <td>${escaparHTML(s.respuestaSecretaria || "En espera")}</td>
                            </tr>
                        `).join("")
                    }
                </tbody>
            </table>
        </div>
    `;
}

function registrarSolicitudCliente() {
    if (usuarioActivo !== "cliente") return;

    const nombre = document.getElementById("solNombre").value.trim() || "Ciudadano";
    const contacto = document.getElementById("solContacto").value.trim();
    const tipo = document.getElementById("solTipo").value;
    const detalle = document.getElementById("solDetalle").value.trim();

    if (!detalle) {
        alert("Escribe la descripción de tu solicitud.");
        return;
    }

    const codigo = crearCodigoSeguimiento("SEC");
    solicitudesSecretaria.push({
        codigo,
        nombre,
        contacto,
        tipo,
        detalle,
        fecha: new Date().toLocaleDateString("es-BO"),
        estado: "Recibida",
        respuestaSecretaria: ""
    });

    if (guardarDatos()) {
        document.getElementById("resultadoSolicitud").innerHTML =
            `<div class="avisocliente"><strong>Solicitud enviada a Secretaría Municipal.</strong><br>Código de seguimiento: <strong>${escaparHTML(codigo)}</strong></div>`;
        mostrarSolicitudesCliente();
    }
}

function mostrarReporteCliente() {
    if (usuarioActivo !== "cliente") return;

    document.getElementById("contenidoCliente").innerHTML = `
        <h2>Reportar un problema (Área de Reportes)</h2>
        <p>Comunica una incidencia relacionada con limpieza, infraestructura, seguridad o puestos. Llegará directamente al encargado de Reportes.</p>
        <div class="formulario-caja formulario-cliente">
            <label for="repNombre">Nombre (opcional)</label>
            <input id="repNombre" type="text" placeholder="Tu nombre">
            <label for="repLugar">Lugar del problema</label>
            <input id="repLugar" type="text" placeholder="Ej. Pasillo central, Feria del Jueves, puesto 12">
            <label for="repTipo">Tipo de problema</label>
            <select id="repTipo">
                <option value="Limpieza">Limpieza</option>
                <option value="Infraestructura">Infraestructura</option>
                <option value="Seguridad">Seguridad</option>
                <option value="Servicios básicos">Servicios básicos</option>
                <option value="Otro">Otro</option>
            </select>
            <label for="repDetalle">Descripción del problema</label>
            <textarea id="repDetalle" rows="4" placeholder="Describe lo que sucede"></textarea>
            <button type="button" onclick="registrarReporteCliente()">Enviar reporte</button>
        </div>
        <div id="resultadoReporte"></div>

        <h3>Tus reportes enviados</h3>
        <div class="tabla-responsive">
            <table>
                <thead>
                    <tr><th>Código</th><th>Lugar</th><th>Tipo</th><th>Estado</th><th>Respuesta</th></tr>
                </thead>
                <tbody>
                    ${reportesCiudadanos.length === 0
                        ? `<tr><td colspan="5">Aún no enviaste reportes.</td></tr>`
                        : reportesCiudadanos.map(r => `
                            <tr>
                                <td>${escaparHTML(r.codigo)}</td>
                                <td>${escaparHTML(r.lugar)}</td>
                                <td>${escaparHTML(r.tipo)}</td>
                                <td>${escaparHTML(r.estado)}</td>
                                <td>${escaparHTML(r.respuesta || "Pendiente")}</td>
                            </tr>
                        `).join("")
                    }
                </tbody>
            </table>
        </div>
    `;
}

function registrarReporteCliente() {
    if (usuarioActivo !== "cliente") return;

    const nombre = document.getElementById("repNombre").value.trim() || "Cliente";
    const lugar = document.getElementById("repLugar").value.trim();
    const tipo = document.getElementById("repTipo").value;
    const detalle = document.getElementById("repDetalle").value.trim();

    if (!lugar || !detalle) {
        alert("Indica el lugar y describe el problema.");
        return;
    }

    const codigo = crearCodigoSeguimiento("REP");
    reportesCiudadanos.push({
        codigo,
        nombre,
        lugar,
        tipo,
        detalle,
        fecha: new Date().toLocaleDateString("es-BO"),
        estado: "Pendiente",
        respuesta: ""
    });

    if (guardarDatos()) {
        document.getElementById("resultadoReporte").innerHTML =
            `<div class="avisocliente"><strong>Reporte enviado al área de Reportes.</strong><br>Código de seguimiento: <strong>${escaparHTML(codigo)}</strong></div>`;
        mostrarReporteCliente();
    }
}
