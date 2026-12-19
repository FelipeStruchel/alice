"""O relay atrás do Caddy em Docker confia só na sub-rede da rede do Caddy (ALICE_RELAY_IPS_DO_PROXY, ex.
172.22.0.0/16). Isso depende do uvicorn aceitar sub-rede em forwarded_allow_ips (0.31+)."""

import asyncio

from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware


async def _app(scope, receive, send):
    corpo = (scope["client"][0] if scope.get("client") else "").encode()
    await send({"type": "http.response.start", "status": 200, "headers": []})
    await send({"type": "http.response.body", "body": corpo})


def _cliente_visto(de: str, confiaveis: str) -> str:
    mw = ProxyHeadersMiddleware(_app, trusted_hosts=confiaveis)
    scope = {
        "type": "http",
        "scheme": "http",
        "client": (de, 40000),
        "headers": [(b"x-forwarded-for", b"203.0.113.9")],
    }
    enviado: list[dict] = []

    async def receive():
        return {"type": "http.request"}

    async def send(msg):
        enviado.append(msg)

    asyncio.run(mw(scope, receive, send))
    return enviado[-1]["body"].decode()


def test_proxy_dentro_da_subrede_informa_o_ip_real():
    assert _cliente_visto("172.22.0.5", "172.22.0.0/16") == "203.0.113.9"


def test_quem_esta_fora_da_subrede_nao_consegue_forjar_o_ip():
    assert _cliente_visto("10.9.8.7", "172.22.0.0/16") == "10.9.8.7"
