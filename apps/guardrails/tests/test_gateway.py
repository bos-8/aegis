import asyncio
import unittest
from unittest.mock import AsyncMock, Mock, patch

from scripts.gateway import handle


class GatewayTests(unittest.IsolatedAsyncioTestCase):
    def request(self, path="/v1/screen", extra=b"", length=2):
        reader = asyncio.StreamReader()
        reader.feed_data(
            f"POST {path} HTTP/1.1\r\nContent-Length: {length}\r\n".encode() + extra + b"\r\n{}"
        )
        reader.feed_eof()
        writer = Mock()
        writer.drain = AsyncMock()
        return reader, writer

    @patch("scripts.gateway.asyncio.open_connection", new_callable=AsyncMock)
    async def test_only_fixed_routes_can_reach_fixed_upstream(self, connection):
        reader, writer = self.request("http://example.invalid/private")
        await handle(reader, writer, asyncio.Semaphore(2))
        self.assertIn(b"404", writer.write.call_args.args[0])
        connection.assert_not_called()

    @patch("scripts.gateway.asyncio.open_connection", new_callable=AsyncMock)
    async def test_body_and_ambiguous_headers_are_rejected_before_upstream(self, connection):
        for extra, length in (
            (b"", 10_000_000),
            (b"Transfer-Encoding: chunked\r\n", 2),
            (b"Content-Length: 3\r\n", 2),
        ):
            reader, writer = self.request(extra=extra, length=length)
            await handle(reader, writer, asyncio.Semaphore(2))
            self.assertNotIn(b"200", writer.write.call_args.args[0])
        connection.assert_not_called()

    @patch("scripts.gateway.asyncio.open_connection", new_callable=AsyncMock)
    async def test_auth_forwarded_only_to_fixed_target_and_slots_released(self, connection):
        source = asyncio.StreamReader()
        source.feed_data(b"HTTP/1.1 401 Unauthorized\r\nContent-Length: 2\r\n\r\n{}")
        upstream = Mock()
        upstream.drain = AsyncMock()
        connection.return_value = source, upstream
        reader, writer = self.request(
            extra=b"Authorization: Bearer synthetic-only\r\nHost: example.invalid\r\n"
        )
        slots = asyncio.Semaphore(1)
        await handle(reader, writer, slots)
        connection.assert_awaited_once_with("guardrails", 8012, limit=16 * 1024)
        self.assertIn(b"Authorization: Bearer synthetic-only", upstream.write.call_args.args[0])
        self.assertNotIn(b"example.invalid", upstream.write.call_args.args[0])
        self.assertIn(b"401", writer.write.call_args.args[0])
        self.assertFalse(slots.locked())
