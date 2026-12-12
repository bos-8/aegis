"""Bounded asynchronous ingress to one fixed isolated model-service upstream."""

import asyncio

MAX_BODY = 81 * 1024 * 1024
MAX_HEADERS = 16 * 1024
ALLOWED = {("GET", "/health/live"), ("GET", "/health/ready"), ("POST", "/v1/screen")}


async def respond(writer, status, payload=b'{"error":"guard_unavailable"}'):
    writer.write(
        f"HTTP/1.1 {status} Result\r\nContent-Type: application/json\r\n"
        f"Content-Length: {len(payload)}\r\n"
        "Cache-Control: no-store\r\nConnection: close\r\n\r\n".encode()
        + payload
    )
    await writer.drain()


async def headers(reader):
    block = await reader.readuntil(b"\r\n\r\n")
    if len(block) > MAX_HEADERS:
        raise ValueError("Header budget exceeded")
    lines = block.decode("ascii").split("\r\n")
    values = {}
    for line in lines[1:-2]:
        key, value = line.split(":", 1)
        key = key.strip().lower()
        if key in values or not key or "\r" in value or "\n" in value:
            raise ValueError("Ambiguous headers")
        values[key] = value.strip()
    if "transfer-encoding" in values:
        raise ValueError("Transfer encoding unsupported")
    return lines[0], values


async def handle(reader, writer, slots):
    upstream = None
    acquired = False
    try:
        if slots.locked():
            await respond(writer, 503)
            return
        await slots.acquire()
        acquired = True
        async with asyncio.timeout(5):
            line, values = await headers(reader)
            method, path, version = line.split(" ")
            if version != "HTTP/1.1" or (method, path) not in ALLOWED:
                await respond(writer, 404)
                return
            length = int(values.get("content-length", "0"))
            if not 0 <= length <= MAX_BODY:
                await respond(writer, 413)
                return
            data = await reader.readexactly(length)
        async with asyncio.timeout(250):
            source, upstream = await asyncio.open_connection("guardrails", 8012, limit=MAX_HEADERS)
            auth = values.get("authorization", "")
            content_type = values.get("content-type", "")
            upstream.write(
                f"{method} {path} HTTP/1.1\r\nHost: guardrails\r\n"
                f"Authorization: {auth}\r\nContent-Type: {content_type}\r\n"
                f"Content-Length: {length}\r\nConnection: close\r\n\r\n".encode()
                + data
            )
            await upstream.drain()
            status_line, result = await headers(source)
            status = int(status_line.split(" ")[1])
            size = int(result["content-length"])
            if not 100 <= status <= 599 or not 0 <= size <= 1024 * 1024:
                raise ValueError("Invalid upstream response")
            payload = await source.readexactly(size)
            await respond(writer, status, payload)
    except (
        OSError,
        ValueError,
        TimeoutError,
        KeyError,
        asyncio.IncompleteReadError,
        asyncio.LimitOverrunError,
    ):
        try:
            await respond(writer, 503)
        except OSError:
            pass
    finally:
        if upstream is not None:
            upstream.close()
        if acquired:
            slots.release()
        writer.close()


async def main():
    slots = asyncio.Semaphore(8)
    server = await asyncio.start_server(
        lambda reader, writer: handle(reader, writer, slots), "0.0.0.0", 8013, limit=MAX_HEADERS
    )
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
