(function () {
    const SUPABASE_URL = 'https://vlnzhrhzzhbzdvhmsuap.supabase.co';
    const SUPABASE_KEY = 'sb_publishable_fmqGGaxEPBatRTMzL5sTnw_FWrgvqr6';

    function detectProject() {
        const host = window.location.hostname.toLowerCase();
        const path = window.location.pathname.toLowerCase();

        if (path.includes('/agenda')) return 'agenda';
        if (host.startsWith('tv.') || path.startsWith('/tv')) return 'tv';
        if (path.includes('/app')) return 'app';
        if (path.includes('/credito')) return 'credito';
        if (path.includes('/multiativos')) return 'multiativos';
        if (path.includes('/mymoney')) return 'mymoney';
        if (path.includes('/corp')) return 'corp';

        return 'portal';
    }

    function detectDevice() {
        const ua = navigator.userAgent || '';
        if (/tablet|ipad|playbook|silk/i.test(ua)) return 'Tablet';
        if (/mobile|android|iphone|ipod|blackberry|opera mini|iemobile/i.test(ua)) return 'Mobile';
        return 'Desktop';
    }

    async function getGeo() {
        try {
            const cached = sessionStorage.getItem('boonus_geo_v1');
            if (cached) return JSON.parse(cached);

            const res = await fetch('https://ipwho.is/');
            if (!res.ok) return { cidade: null, estado: null };
            const data = await res.json();
            const geo = {
                cidade: data.city || null,
                estado: data.region_code || data.region || null
            };
            sessionStorage.setItem('boonus_geo_v1', JSON.stringify(geo));
            return geo;
        } catch (_) {
            return { cidade: null, estado: null };
        }
    }

    async function sendLog({ tipo = 'visitante', email = null, projetoId = null, assinanteId = null } = {}) {
        try {
            const proj = projetoId || detectProject();
            if (proj === 'corp') return;

            const geo = await getGeo();
            const payload = {
                tipo: tipo,
                projeto_id: proj,
                pagina: window.location.pathname || '/',
                assinante_id: assinanteId || null,
                usuario_email: email ? String(email).trim().toLowerCase() : null,
                cidade: geo.cidade,
                estado: geo.estado,
                dispositivo: detectDevice()
            };

            await fetch(`${SUPABASE_URL}/rest/v1/corp_logs_acesso`, {
                method: 'POST',
                headers: {
                    'apikey': SUPABASE_KEY,
                    'Authorization': `Bearer ${SUPABASE_KEY}`,
                    'Content-Type': 'application/json',
                    'Prefer': 'return=minimal'
                },
                body: JSON.stringify(payload),
                keepalive: true
            });
        } catch (_) {
            // Falha silenciosa
        }
    }

    // Registra visita anônima inicial (1x por aba)
    const pageKey = 'boonus_hit_' + window.location.hostname + window.location.pathname;
    if (!sessionStorage.getItem(pageKey)) {
        sessionStorage.setItem(pageKey, '1');
        sendLog({ tipo: 'visitante' });
    }

    window.BoonusTracker = {
        logAuth: function (tipo, email, projetoId) {
            const validTipo = (tipo === 'assinante' || tipo === 'usuario') ? tipo : 'usuario';
            sendLog({ tipo: validTipo, email: email, projetoId: projetoId || detectProject() });
        },

        registrarAssinanteDegustacao: async function (email, projetoId, nome, origem) {
            const cleanEmail = String(email || '').trim().toLowerCase();
            if (!cleanEmail) return { ok: false, motivo: 'email_vazio' };
            const proj = projetoId || detectProject();
            try {
                const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/corp_registrar_assinante_degustacao`, {
                    method: 'POST',
                    headers: {
                        'apikey': SUPABASE_KEY,
                        'Authorization': `Bearer ${SUPABASE_KEY}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        p_email: cleanEmail,
                        p_projeto_id: proj,
                        p_nome: nome || null,
                        p_origem: origem || 'signup'
                    }),
                    keepalive: true
                });
                if (!res.ok) return { ok: false, motivo: 'rpc_error' };
                return await res.json();
            } catch (_) {
                return { ok: false, motivo: 'network_error' };
            }
        },

        validarELogar: async function (email, projetoId) {
            const proj = projetoId || detectProject();
            try {
                const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/corp_validar_acesso`, {
                    method: 'POST',
                    headers: {
                        'apikey': SUPABASE_KEY,
                        'Authorization': `Bearer ${SUPABASE_KEY}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        p_email: String(email || '').trim().toLowerCase(),
                        p_projeto_id: proj
                    })
                });

                if (!res.ok) return { permitido: true, tipo: 'usuario', motivo: 'Fallback' };
                const data = await res.json();

                if (data && data.permitido) {
                    sendLog({
                        tipo: data.tipo || 'usuario',
                        email: email,
                        projetoId: proj,
                        assinanteId: data.assinante_id || null
                    });
                }
                return data;
            } catch (_) {
                return { permitido: true, tipo: 'usuario', motivo: 'Fallback' };
            }
        }
    };
})();
