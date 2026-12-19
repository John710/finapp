/**
 * The shoutrrr providers the profile field knows (the same list as in FinApp): the key is
 * the URL scheme, the placeholder shows the address shape for the chosen service, and the
 * docs link opens that service's page in the Shoutrrr documentation. Labels are the
 * services' own names; "custom" is a plain http(s) webhook.
 */
export interface ShoutrrrProviderDef {
  key: string;
  label: string;
  placeholder: string;
  docsUrl: string;
}

export const SHOUTRRR_PROVIDERS: ShoutrrrProviderDef[] = [
  {
    key: "telegram",
    label: "Telegram",
    placeholder: "telegram://bot-token@telegram?chats=@channel-1,chat-id-1",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/telegram/",
  },
  {
    key: "discord",
    label: "Discord",
    placeholder: "discord://token@id",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/discord/",
  },
  {
    key: "gotify",
    label: "Gotify",
    placeholder: "gotify://gotify-host/token",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/push/gotify/",
  },
  {
    key: "slack",
    label: "Slack",
    placeholder: "slack://token-a/token-b/token-c",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/slack/",
  },
  {
    key: "matrix",
    label: "Matrix",
    placeholder: "matrix://username:password@host:port/?rooms=!roomID1",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/matrix/",
  },
  {
    key: "ntfy",
    label: "Ntfy",
    placeholder: "ntfy://username:password@ntfy.sh/topic",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/push/ntfy/",
  },
  {
    key: "pushover",
    label: "Pushover",
    placeholder: "pushover://shoutrrr:apiToken@userKey/?devices=device1",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/push/pushover/",
  },
  {
    key: "pushbullet",
    label: "Pushbullet",
    placeholder: "pushbullet://api-token/device/#channel/email",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/push/pushbullet/",
  },
  {
    key: "bark",
    label: "Bark",
    placeholder: "bark://devicekey@host",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/push/bark/",
  },
  {
    key: "email",
    label: "Email (SMTP)",
    placeholder: "smtp://username:password@host:port/?from=fromAddress&to=recipient1",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/email/smtp/",
  },
  {
    key: "googlechat",
    label: "Google Chat",
    placeholder: "googlechat://chat.googleapis.com/v1/spaces/FOO/messages?key=bar&token=baz",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/googlechat/",
  },
  {
    key: "mattermost",
    label: "Mattermost",
    placeholder: "mattermost://username@mattermost-host/token/channel",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/mattermost/",
  },
  {
    key: "rocketchat",
    label: "Rocket.Chat",
    placeholder: "rocketchat://username@rocketchat-host/token/channel",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/rocketchat/",
  },
  {
    key: "teams",
    label: "Microsoft Teams",
    placeholder: "teams://group@tenant/altId/groupOwner?host=organization.webhook.office.com",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/teams/",
  },
  {
    key: "zulip",
    label: "Zulip",
    placeholder: "zulip://bot-mail:bot-key@zulip-domain/?stream=name-or-id&topic=name",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/zulip/",
  },
  {
    key: "ifttt",
    label: "IFTTT",
    placeholder: "ifttt://key/?events=event1&value1=value1",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/push/ifttt/",
  },
  {
    key: "join",
    label: "Join",
    placeholder: "join://shoutrrr:api-key@join/?devices=device1",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/push/join/",
  },
  {
    key: "opsgenie",
    label: "OpsGenie",
    placeholder: "opsgenie://host/token?responders=responder1",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/incident/opsgenie/",
  },
  {
    key: "generic",
    label: "Generic Webhook",
    placeholder: "generic://example.com?template=json",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/specialized/generic/",
  },
  {
    key: "custom",
    label: "Custom HTTP(S)",
    placeholder: "https://example.com/webhook",
    docsUrl: "",
  },
];

/** The provider a shoutrrr address belongs to (a plain http(s) URL is "custom"), or "" when unknown. */
export function detectShoutrrrProvider(url: string): string {
  if (!url) return "";
  const lower = url.trim().toLowerCase();
  for (const provider of SHOUTRRR_PROVIDERS) {
    if (provider.key === "custom") {
      if (lower.startsWith("http://") || lower.startsWith("https://")) return provider.key;
      continue;
    }
    if (lower.startsWith(`${provider.key}://`) || lower.startsWith(`${provider.key}+`)) {
      return provider.key;
    }
  }
  return "";
}
