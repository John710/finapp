/** FinApp destination policy for the shared notification gateway. */
import { createNotificationGateway } from "@/lib/notification-gateway-core";
import { resolveAllowedAddress } from "./ssrf.ts";

export function notificationGateway() {
  return createNotificationGateway(resolveAllowedAddress);
}
