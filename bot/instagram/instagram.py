#!/usr/bin/env python3
"""Ikorart · conector de Instagram del asistente.

Entra a la cuenta de Instagram del negocio con usuario y contraseña (una sola vez; la contraseña NO se
guarda, solo la sesión) y revisa los mensajes directos. No usa la API de Meta: es una conexión NO oficial
(librería instagrapi) y Instagram puede pedir verificaciones o limitar cuentas que actúen como robots, así
que este conector va muy despacio a propósito:
  · Responde dentro del horario del panel. Fuera de él solo revisa la bandeja cada 15-22 s (igual que en horario), sin marcar
    nada como visto, para dar UNA bienvenida (con el enlace de la web) a quien escribe por primera vez,
    igual que WhatsApp; lo demás queda guardado en el panel sin responder.
  · Revisa la bandeja cada 15 a 22 s (al azar), solo los chats sin leer y las solicitudes de mensaje,
    para responder en unos 20 s; con una conversación en curso (un pedido paso a paso), cada 10-15 s.
    Si Instagram pide ir más despacio, hace una pausa larga sola.
  · Solo responde a quien le escribe, en chats de una persona (nunca grupos) y nunca inicia conversaciones.
  · Antes de responder marca como visto, espera y «escribe» un rato acorde al largo del mensaje; deja al
    menos 8 s entre respuestas y como máximo 40 por hora en total.
  · Si alguien del equipo escribió en ese chat en las últimas 12 horas, no se mete.
  · Si Instagram pide verificación o pide esperar, se detiene solo y lo avisa en el panel.

Uso:
  instagram.py vincular     pide usuario, contraseña y el código de verificación si Instagram lo pide
  instagram.py              servicio (lo arranca systemd: ikorart-bot-instagram)
"""

import datetime
import getpass
import json
import os
import random
import sys
import time
import urllib.request

E = os.environ
ESCALA = float(E.get("ESCALA_TIEMPO", "1"))  # solo para pruebas: acelera todas las esperas
C = {
    "nucleo": E.get("NUCLEO_URL", f"http://127.0.0.1:{E.get('PUERTO', '8787')}").rstrip("/"),
    "clave": E.get("BOT_CLAVE", ""),
    "sesion": E.get("IG_SESION", "/var/lib/ikorart-bot/instagram.json"),
    "estado": E.get("IG_ESTADO", "/var/lib/ikorart-bot/instagram-estado.json"),
    "proxy": E.get("IG_PROXY", ""),  # opcional: proxy residencial o móvil (http://usuario:clave@host:puerto)
    "revisar": (float(E.get("IG_REVISAR_MIN_S", "15")), float(E.get("IG_REVISAR_MAX_S", "22"))),
    # con una conversación en curso (respondió hace menos de 10 min) revisa aún más seguido
    "revisar_activo": (float(E.get("IG_ACTIVO_MIN_S", "10")), float(E.get("IG_ACTIVO_MAX_S", "15"))),
    "silencio": float(E.get("IG_SILENCIO_S", "4")),  # el último mensaje del cliente debe tener esta edad
    "separacion": float(E.get("IG_SEPARACION_S", "8")),
    "max_hora": int(E.get("IG_MAX_HORA", "40")),
    "edad_max": float(E.get("IG_EDAD_MAX_MIN", "60")) * 60,
    "pausa_humano": float(E.get("PAUSA_HUMANO_H", "12")) * 3600,
}


def log(*a):
    print(datetime.datetime.now().isoformat(timespec="seconds"), "[instagram]", *a, flush=True)


def dormir(s):
    time.sleep(max(0.0, s) * ESCALA)


def nucleo(ruta, cuerpo=None):
    datos = None if cuerpo is None else json.dumps(cuerpo).encode()
    req = urllib.request.Request(C["nucleo"] + ruta, datos, {"Content-Type": "application/json", "X-Clave": C["clave"]})
    with urllib.request.urlopen(req, timeout=660) as r:
        return json.load(r)


def avisar(texto, conectado):
    try:
        nucleo("/estado", {"canal": "instagram", "estado": texto, "conectado": conectado})
    except Exception as e:  # el núcleo puede estar reiniciándose
        log("estado:", e)


def segundos(ts):
    """Edad de un mensaje en segundos (instagrapi da la hora sin zona, en hora local del servidor)."""
    return time.time() - ts.timestamp()


TIPOS = {
    "media": "[envió una foto]", "raven_media": "[envió una foto temporal]", "voice_media": "[envió una nota de voz]",
    "clip": "[compartió un reel]", "xma_clip": "[compartió un reel]", "media_share": "[compartió una publicación]",
    "xma_media_share": "[compartió una publicación]", "story_share": "[compartió una historia]",
    "xma_story_share": "[compartió una historia]", "reel_share": "[respondió a una historia]",
    "animated_media": "[envió un GIF]", "link": None, "location": "[envió una ubicación]",
}


def texto_de(m):
    """Lo que el cliente escribió. Lo que no es texto se describe; los «me gusta» y reacciones se ignoran."""
    if m.text:
        return m.text
    t = m.item_type or ""
    if t == "link" and m.link:
        return getattr(m.link, "text", "") or "[envió un enlace]"
    return TIPOS.get(t) or ""


def es_propio(m, propio):
    return bool(m.is_sent_by_viewer) or (m.user_id is not None and str(m.user_id) == propio)


class Conector:
    def __init__(self, cl, guardar_estado=True):
        self.cl = cl
        self.guardar = guardar_estado
        self.envios = []
        self.ultimo_envio = 0.0
        self.mem = self._leer()

    # -- memoria entre reinicios: qué mensajes ya se atendieron y cuáles mandó el bot
    def _leer(self):
        try:
            with open(C["estado"]) as f:
                m = json.load(f)
        except (OSError, ValueError):
            m = {}
        m.setdefault("hilos", {})
        m.setdefault("bot", [])
        m.setdefault("fuera", {})
        return m

    def _escribir(self):
        if not self.guardar:
            return
        self.mem["bot"] = self.mem["bot"][-500:]
        if len(self.mem["fuera"]) > 300:
            self.mem["fuera"] = dict(sorted(self.mem["fuera"].items(), key=lambda kv: kv[1])[-300:])
        tmp = C["estado"] + ".tmp"
        with open(tmp, "w") as f:
            json.dump(self.mem, f)
        os.replace(tmp, C["estado"])

    # -- una vuelta por la bandeja
    def revisar(self):
        propio = str(self.cl.user_id)
        hilos = list(self.cl.direct_threads(amount=10, selected_filter="unread", thread_message_limit=10))
        dormir(random.uniform(0.5, 1.5))
        # solicitudes de mensaje (clientes que no siguen la cuenta): se aceptan solo si traen texto
        for t in self.cl.direct_pending_inbox(amount=5):
            if t.is_group or not any(texto_de(m) and not es_propio(m, propio) for m in t.messages):
                continue
            dormir(random.uniform(1, 2))
            self.cl.direct_pending_approve(int(t.id))
            log(f"solicitud de mensaje aceptada ({t.users[0].username if t.users else t.id})")
            hilos.append(t)
        hilos.sort(key=lambda t: t.last_activity_at or datetime.datetime.min)
        for t in hilos:
            self.hilo(t, propio)

    # -- fuera de horario: solo la bienvenida a quien escribe por primera vez
    def revisar_fuera(self):
        propio = str(self.cl.user_id)
        hilos = [(t, False) for t in self.cl.direct_threads(amount=10, selected_filter="unread", thread_message_limit=10)]
        dormir(random.uniform(0.5, 1.5))
        hilos += [(t, True) for t in self.cl.direct_pending_inbox(amount=5)]
        for t, pendiente in hilos:
            self.bienvenida(t, propio, pendiente)

    def bienvenida(self, t, propio, pendiente):
        if t.is_group or not t.users:
            return
        tid = str(t.id)
        otro = t.users[0]
        cliente, usuario = str(otro.pk), otro.username
        msgs = sorted(t.messages, key=lambda m: m.timestamp)
        ya = any(es_propio(m, propio) for m in msgs)  # ya se le escribió antes: no es primera vez
        hecho = max(self.mem["fuera"].get(tid, 0), self.mem["hilos"].get(tid, 0))
        nuevos = [m for m in msgs if texto_de(m) and m.timestamp.timestamp() > hecho and segundos(m.timestamp) < C["edad_max"]]
        if not nuevos:
            return
        if segundos(nuevos[-1].timestamp) < C["silencio"]:
            return  # aún está escribiendo: en la próxima vuelta
        g = nucleo("/guardar", {"canal": "instagram", "cliente": cliente, "usuario": usuario,
                                "mensajes": [{"texto": texto_de(m)[:2000], "mid": str(m.id)} for m in nuevos]})
        self.mem["fuera"][tid] = nuevos[-1].timestamp.timestamp()
        self._escribir()
        texto = None if ya else (g.get("bienvenida") or {}).get("texto")
        if not texto:
            return  # queda guardado en el panel; se responde cuando empiece el horario
        hace_hora = time.time() - 3600
        self.envios = [x for x in self.envios if x > hace_hora]
        if len(self.envios) >= C["max_hora"]:
            log(f"pausa: ya respondió {C['max_hora']} mensajes en la última hora (sin bienvenida a @{usuario})")
            return
        espera = self.ultimo_envio + random.uniform(C["separacion"], C["separacion"] * 1.6) - time.time()
        dormir(espera)
        if pendiente:  # solicitud de mensaje: se acepta para poder saludar
            self.cl.direct_pending_approve(int(t.id))
            dormir(random.uniform(1, 2))
        self.cl.direct_send_seen(int(t.id))
        dormir(random.uniform(2, 4) + min(5, max(2, len(texto) * 0.02)))
        enviado = self.cl.direct_send(texto, thread_ids=[int(t.id)])
        mid = str(getattr(enviado, "id", "") or "")
        if mid:
            self.mem["bot"].append(mid)
        self.mem["hilos"][tid] = self.mem["fuera"][tid]
        self.ultimo_envio = time.time()
        self.envios.append(self.ultimo_envio)
        self._escribir()
        try:
            nucleo("/enviado", {"canal": "instagram", "cliente": cliente, "usuario": usuario, "texto": texto,
                                "mid": mid or None, "aparte": True})
        except Exception as e:
            log("enviado:", e)
        log(f"bienvenida a @{usuario} (fuera de horario)")

    def hilo(self, t, propio):
        if t.is_group or not t.users:
            return
        tid = str(t.id)
        otro = t.users[0]
        cliente, usuario = str(otro.pk), otro.username
        msgs = sorted(t.messages, key=lambda m: m.timestamp)
        bot = set(self.mem["bot"])
        # ¿escribió alguien del equipo hace poco? entonces el bot no se mete
        equipo = [m for m in msgs if es_propio(m, propio) and str(m.id) not in bot]
        if any(segundos(m.timestamp) < C["pausa_humano"] for m in equipo):
            for m in equipo:
                if segundos(m.timestamp) < C["pausa_humano"]:
                    try:
                        nucleo("/humano", {"canal": "instagram", "cliente": cliente, "usuario": usuario,
                                           "texto": texto_de(m) or "[adjunto]", "mid": str(m.id)})
                    except Exception as e:
                        log("humano:", e)
            return
        # mensajes del cliente después de la última respuesta, que aún no se atendieron
        ultimo_propio = max((m.timestamp for m in msgs if es_propio(m, propio)), default=None)
        visto = self.mem["hilos"].get(tid, 0)
        nuevos = [m for m in msgs if not es_propio(m, propio) and texto_de(m)
                  and (ultimo_propio is None or m.timestamp > ultimo_propio)
                  and m.timestamp.timestamp() > visto and segundos(m.timestamp) < C["edad_max"]]
        if not nuevos:
            return
        if segundos(nuevos[-1].timestamp) < C["silencio"]:
            return  # aún está escribiendo: en la próxima vuelta
        r = nucleo("/responder", {"canal": "instagram", "cliente": cliente, "usuario": usuario,
                                  "mensajes": [{"texto": texto_de(m)[:2000], "mid": str(m.id)} for m in nuevos]})
        self.mem["hilos"][tid] = nuevos[-1].timestamp.timestamp()
        self._escribir()
        texto = r.get("texto")
        if not texto:
            if r.get("motivo"):
                log(f"no responde a @{usuario}: {r['motivo']}")
            return
        hace_hora = time.time() - 3600
        self.envios = [x for x in self.envios if x > hace_hora]
        if len(self.envios) >= C["max_hora"]:
            log(f"pausa: ya respondió {C['max_hora']} mensajes en la última hora")
            return
        # como una persona: separa las respuestas, abre el chat, «escribe» un rato y envía
        espera = self.ultimo_envio + random.uniform(C["separacion"], C["separacion"] * 1.6) - time.time()
        dormir(espera)
        self.cl.direct_send_seen(int(t.id))
        dormir(random.uniform(1, 2) + min(5, max(2, len(texto) * 0.02)))
        enviado = self.cl.direct_send(texto, thread_ids=[int(t.id)])
        mid = str(getattr(enviado, "id", "") or "")
        if mid:
            self.mem["bot"].append(mid)
        self.ultimo_envio = time.time()
        self.envios.append(self.ultimo_envio)
        self._escribir()
        try:
            nucleo("/enviado", {"canal": "instagram", "cliente": cliente, "usuario": usuario, "texto": texto, "mid": mid or None,
                                "ticket": r.get("ticket")})
        except Exception as e:
            log("enviado:", e)
        log(f"respondió a @{usuario}")


def nuevo_cliente():
    from instagrapi import Client

    cl = Client()
    cl.delay_range = [1, 2]  # pausa al azar entre peticiones, como una persona
    cl.set_locale("es_VE")
    cl.set_country("VE")
    cl.set_country_code(58)
    cl.set_timezone_offset(-4 * 3600)
    if C["proxy"]:
        cl.set_proxy(C["proxy"])
    return cl


def vincular():
    from instagrapi.exceptions import BadPassword, ChallengeError, TwoFactorRequired

    print("\nEntrar a Instagram. La contraseña no se muestra al escribir y NO se guarda (solo la sesión).")
    usuario = input("   Usuario de Instagram (sin @): ").strip().lstrip("@")
    clave = getpass.getpass("   Contraseña: ")
    cl = nuevo_cliente()
    if os.path.exists(C["sesion"]):  # mismo «teléfono» que la vez anterior: Instagram lo ve menos raro
        try:
            viejo = json.load(open(C["sesion"]))
            cl.set_uuids(viejo.get("uuids", {}))
            cl.set_device(viejo.get("device_settings", {}))
        except Exception:
            pass

    def pedir_codigo(_usuario, via):
        medio = {0: "SMS", 1: "correo"}.get(int(via) if str(via).isdigit() else -1, str(via))
        return input(f"   Instagram envió un código de seguridad por {medio}. Escríbelo: ").strip()

    cl.challenge_code_handler = pedir_codigo
    try:
        try:
            cl.login(usuario, clave)
        except TwoFactorRequired:
            print("   Instagram pide verificación en dos pasos. Si en el teléfono te pide elegir un número entre 3,")
            print("   NO elijas ninguno (aquí no se puede ver cuál es): usa un código de respaldo de 8 cifras")
            print("   (Centro de cuentas → Contraseña y seguridad → Autenticación en dos pasos → Códigos de respaldo)")
            print("   o el código de la app autenticadora o del SMS.")
            codigo = input("   Código: ").strip().replace(" ", "")
            cl.login(usuario, clave, verification_code=codigo)
    except BadPassword:
        print("   Instagram dice que la contraseña no es correcta (o que bloqueó el intento). Revisa y repite.")
        return 1
    except ChallengeError as e:
        print("   Instagram pide una verificación que no se puede hacer desde aquí:", e)
        print("   Abre Instagram en el teléfono, toca «Fui yo» si aparece el aviso de inicio de sesión, y repite.")
        return 1
    finally:
        clave = None
    os.umask(0o077)
    cl.dump_settings(C["sesion"])
    os.chmod(C["sesion"], 0o600)
    print(f"\n   Vinculado: @{usuario}. Si Instagram avisa en el teléfono de un inicio de sesión, confirma «Fui yo».")
    return 0


def servicio():
    from instagrapi.exceptions import (ChallengeError, ClientThrottledError, FeedbackRequired, LoginRequired,
                                       PleaseWaitFewMinutes, RateLimitError)

    def sesion_mtime():
        try:
            return os.stat(C["sesion"]).st_mtime
        except OSError:
            return 0

    cl, conector, cargada = None, None, -1
    proxima_vuelta, ultimo_latido, detenido, fallos = 0.0, 0.0, "", 0
    texto, conectado = "Iniciando…", False
    while True:
        ahora = time.time()
        m = sesion_mtime()
        if m != cargada:  # sesión nueva (o primera vez): se carga sin pedir nada a Instagram
            cargada, detenido, fallos = m, "", 0
            if m:
                cl = nuevo_cliente()
                cl.load_settings(C["sesion"])
                cl.set_locale("es_VE")
                conector = Conector(cl)
                texto, conectado = "Sesión cargada. Espera al horario del bot.", True
                log(f"sesión cargada (cuenta {cl.user_id})")
            else:
                texto, conectado = "Sin vincular: en el servidor ejecuta bot-vps.sh instagram", False
        if ahora - ultimo_latido > 60:
            ultimo_latido = ahora
            avisar(detenido or texto, conectado and not detenido)
        if not cl or detenido or ahora < proxima_vuelta:
            dormir(15)
            continue
        try:
            p = nucleo("/permitido?canal=instagram")
            permitido = p.get("si") is True
        except Exception as e:
            log("núcleo:", e)
            dormir(30)
            continue
        fuera = not permitido
        if fuera and p.get("motivo") != "fuera de horario":  # bot o canal apagado: Instagram ni se entera
            proxima_vuelta = ahora + 60
            continue
        try:
            if fuera:  # fuera de horario: solo la bienvenida a quien escribe por primera vez, revisando más despacio
                conector.revisar_fuera()
                texto, conectado = f"Fuera de horario: solo da la bienvenida. Última revisión: {time.strftime('%H:%M')}.", True
                proxima_vuelta = time.time() + random.uniform(*C["revisar"])
                continue
            conector.revisar()
            fallos = 0
            texto, conectado = f"Conectado. Última revisión: {time.strftime('%H:%M')}.", True
            activo = time.time() - conector.ultimo_envio < 600
            proxima_vuelta = time.time() + random.uniform(*C["revisar_activo" if activo else "revisar"])
        except LoginRequired:
            detenido = "La sesión de Instagram se cerró. Vuelve a vincular: bot-vps.sh instagram"
        except ChallengeError:
            detenido = ("Instagram pidió verificar la cuenta. Abre Instagram en el teléfono, confirma «Fui yo» "
                        "y vuelve a vincular: bot-vps.sh instagram")
        except (PleaseWaitFewMinutes, RateLimitError, FeedbackRequired, ClientThrottledError) as e:
            minutos = random.uniform(45, 90)
            texto = f"Instagram pidió ir más despacio: pausa de {round(minutos)} min."
            log(texto, type(e).__name__)
            proxima_vuelta = time.time() + minutos * 60
        except Exception as e:
            fallos += 1
            minutos = min(60, 5 * fallos)
            texto = f"Error ({type(e).__name__}): reintenta en {minutos} min."
            log(texto, e)
            proxima_vuelta = time.time() + minutos * 60
        if detenido:
            log(detenido)
            avisar(detenido, False)
            ultimo_latido = time.time()


if __name__ == "__main__":
    if sys.argv[1:2] == ["vincular"]:
        sys.exit(vincular())
    servicio()
