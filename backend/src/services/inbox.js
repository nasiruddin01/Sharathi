const conversations = require("../repositories/conversations");
const connections = require("../repositories/connections");
const organizations = require("../repositories/organizations");
const aiAgent = require("./aiAgent");
const channels = require("../channels");
const { splitText } = require("../lib/text");
const { describeApiError } = require("../lib/errors");
const log = require("../lib/logger")("inbox");

/** The single path every inbound message takes, whichever platform it came from. */
class InboxService {
  constructor() {
    this.io = null;
    this.queues = new Map();
  }

  attach(io) {
    this.io = io;
  }

  /** Only that organization's open dashboards hear about its messages. */
  publish(conversation, message) {
    this.io?.to(`org:${conversation.orgId}`).emit("new_message", { conversation, message });
  }

  /** The organization that connected this account; accounts set in .env belong to the default one. */
  ownerOf(channel, accountId) {
    const connection = connections.find(channel.id, accountId);
    if (connection) return organizations.find(connection.orgId);
    const isEnvAccount = (channel.staticAccounts?.() || []).some(
      (account) => account.accountId === accountId || account.accountId === "env",
    );
    if (isEnvAccount) return organizations.find(organizations.defaultId());
    return null;
  }

  record(conversation, message) {
    const saved = conversations.addMessage(conversation.id, message);
    this.publish({ ...conversation, updatedAt: saved.timestamp }, saved);
    return saved;
  }

  /** Runs tasks for one contact in order, so quick follow-ups never race each other. */
  enqueue(key, task) {
    const previous = this.queues.get(key) || Promise.resolve();
    const next = previous.then(task, task);
    const settled = next.catch(() => {});
    this.queues.set(key, settled);
    settled.then(() => {
      if (this.queues.get(key) === settled) this.queues.delete(key);
    });
    return next;
  }

  /** Handles a verified platform event: store, answer, deliver. */
  async receive(channel, event) {
    if (event.eventId && !conversations.claimEvent(`${channel.id}:${event.eventId}`)) return;
    const key = `${channel.id}:${event.accountId}:${event.contactId}`;
    await this.enqueue(key, () => this.answer(channel, event));
  }

  async answer(channel, event) {
    const org = this.ownerOf(channel, event.accountId);
    if (!org || org.status !== "active") {
      log.warn("Ignored a message for an account no active organization owns", { channel: channel.id });
      return;
    }
    const conversation = conversations.open({
      orgId: org.id,
      channel: channel.id,
      accountId: event.accountId,
      contactId: event.contactId,
      contactName: event.contactName,
    });
    this.record(conversation, { role: "user", content: event.text });

    const reply = await aiAgent.generateReply(conversation, channel, org);
    if (!reply) return; // Public comment that needs no answer.

    try {
      for (const text of splitText(reply, channel.maxLength)) {
        await channel.send({ ...event, text });
      }
      this.record(conversation, { role: "assistant", content: reply });
    } catch (error) {
      const reason = describeApiError(error);
      log.error("Reply was not delivered", { channel: channel.id, conversation: conversation.id, reason });
      this.record(conversation, { role: "assistant", content: reply, status: "failed", error: reason });
    }
  }

  /** Dashboard test: runs the agent as if on `channelId` but never contacts the platform. */
  async simulate({ org, channelId, contactId, text }) {
    const channel = channels.get(channelId) || { id: "direct", label: "Direct", kind: "dm" };
    const conversation = conversations.open({
      orgId: org.id,
      channel: channel.id,
      accountId: `simulator-${org.id}`,
      contactId,
      contactName: `${contactId} (test)`,
    });
    return this.enqueue(`simulator:${conversation.id}`, async () => {
      this.record(conversation, { role: "user", content: text, status: "simulated" });
      const reply = await aiAgent.generateReply(conversation, channel, org);
      if (reply) this.record(conversation, { role: "assistant", content: reply, status: "simulated" });
      return reply;
    });
  }
}

module.exports = new InboxService();
