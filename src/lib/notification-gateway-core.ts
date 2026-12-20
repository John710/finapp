/** A private CONNECT gateway pins validated destination IPs for every Shoutrrr transport. */
import { randomBytes } from "node:crypto";
import http from "node:http";
import net from "node:net";
import type { Duplex } from "node:stream";

export async function createNotificationGateway(
  resolveAllowedAddress: (host: string) => Promise<string>,
) {
  const token = randomBytes(32).toString("hex");
  const sockets = new Set<Duplex>();
  const server = http.createServer((_request, response) => response.writeHead(405).end());
  server.on("connect", (request, socket, head) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    (socket as net.Socket).setTimeout(30_000, () => socket.destroy());
    void (async () => {
      try {
        if (request.headers["proxy-authorization"] !== `Bearer ${token}`)
          throw new Error("Unauthorized");
        const target = new URL(`http://${request.url}`);
        const port = Number(target.port || 80);
        if (
          target.username ||
          target.password ||
          target.pathname !== "/" ||
          target.search ||
          !Number.isInteger(port) ||
          port < 1 ||
          port > 65535
        )
          throw new Error("Invalid target");
        const address = await resolveAllowedAddress(target.hostname);
        if (socket.destroyed) return;
        const remote = net.connect({ host: address, port });
        sockets.add(remote);
        remote.on("close", () => {
          sockets.delete(remote);
          socket.destroy();
        });
        socket.on("close", () => remote.destroy());
        remote.setTimeout(30_000, () => remote.destroy());
        remote.on("error", () => socket.destroy());
        remote.once("connect", () => {
          socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
          if (head.length) remote.write(head);
          socket.pipe(remote).pipe(socket);
        });
      } catch {
        if (!socket.destroyed) socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      }
    })();
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address() as net.AddressInfo;
  return {
    address: `127.0.0.1:${address.port}`,
    token,
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
