"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useStudent, useStudentAction } from "../hooks/use-student";
import type { TicketProposal } from "../types";
import { formatTime, hoursLabel } from "../utilities/time";
import { Icon } from "./icon";
import { Freshness } from "./common";
import styles from "../student.module.css";

interface Message {
  id: number;
  role: "assistant" | "user";
  text: string;
  proposal?: TicketProposal;
}
const suggestions = [
  "How long is the queue?",
  "When is the best time to collect my parcel?",
  "I have class until 3:30 PM.",
  "Can I get a ticket now?",
  "Will I have enough time before closing?",
];
export function StudentAssistant() {
  const { agent, clock, snapshot, uncertainWrite, href, demo, agentAvailable } =
    useStudent();
  const action = useStudentAction();
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 0,
      role: "assistant",
      text:
        agentAvailable === false
          ? "Live Personal Agent integration is not connected. Use ordinary ticketing from Home; no chat request can issue a ticket here."
          : "Hi, I’m your pickup co-pilot. Tell me about your day and I’ll help you find a good moment to collect your parcel. What’s on your mind?",
    },
  ]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [now, setNow] = useState(() => clock.now().getTime());
  const [retry, setRetry] = useState<string | null>(null);
  const sequence = useRef(1);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(clock.now().getTime()), 1_000);
    return () => clearInterval(timer);
  }, [clock]);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [messages, action.busy]);
  function append(message: Omit<Message, "id">) {
    const item = { ...message, id: sequence.current++ };
    setMessages((current) => [...current, item]);
  }
  function ask(text: string, isRetry = false) {
    if (!text.trim() || action.busy || agentAvailable === false) return;
    void action.run(async () => {
      if (!isRetry) append({ role: "user", text: text.trim() });
      setInput("");
      setRetry(text);
      const reply = await agent.consult(text.trim());
      if (reply.proposal) setPending(reply.proposal.id);
      append({ role: "assistant", ...reply });
      setRetry(null);
    });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    ask(input);
  }
  function confirm(proposal: TicketProposal) {
    void action.write(
      () => agent.confirm(proposal.id),
      (ticket) => {
        setPending(null);
        append({
          role: "assistant",
          text: `Your synthetic ticket is ${ticket.displayNumber} — ${ticket.status}. This is the actual mock result. Open My Ticket for your queue position and updates.`,
        });
      },
    );
  }
  return (
    <>
      <div className={styles.pageHeading}>
        <div>
          <p className={styles.eyebrow}>A LITTLE LESS GUESSWORK</p>
          <h1>
            Your pickup co-pilot<span className={styles.headingDot}>.</span>
          </h1>
          <p>A plan that fits around your day, not the other way around.</p>
        </div>
        <span className={styles.outlineBadge}>
          <Icon name="spark" size={16} />{" "}
          {demo ? "Synthetic assistant" : "Personal Agent · not connected"}
        </span>
      </div>
      <div className={styles.assistantGrid}>
        <section className={styles.chatCard} aria-labelledby="chat-heading">
          <div className={styles.chatHeader}>
            <span className={styles.sparkTile}>
              <Icon name="spark" size={23} />
            </span>
            <div>
              <h2 id="chat-heading">AI Pickup Assistant</h2>
              <span>
                <i
                  className={
                    agentAvailable === false
                      ? styles.offlineDot
                      : styles.onlineDot
                  }
                />{" "}
                {agentAvailable === false
                  ? "Live connection unavailable"
                  : "Here to help you plan"}
              </span>
            </div>
            <span className={styles.chatMock}>
              {demo ? "MOCK" : "UNAVAILABLE"}
            </span>
          </div>
          <div
            ref={scroll}
            className={styles.chatLog}
            role="log"
            aria-label="Conversation"
            aria-live="polite"
            aria-relevant="additions"
          >
            <div className={styles.chatDate}>
              {demo
                ? "TODAY · SYNTHETIC CONVERSATION"
                : "PERSONAL AGENT · NOT CONNECTED"}
            </div>
            {messages.map((message) => (
              <div
                key={message.id}
                className={
                  message.role === "user"
                    ? styles.userMessage
                    : styles.assistantMessage
                }
              >
                {message.role === "assistant" && (
                  <span className={styles.messageAvatar}>
                    <Icon name="spark" size={17} />
                  </span>
                )}
                <div>
                  <div className={styles.messageBubble}>{message.text}</div>
                  {message.proposal && (
                    <div className={styles.proposalCard}>
                      <span className={styles.sectionLabel}>
                        <Icon name="ticket" size={15} /> YOUR CONFIRMATION
                        NEEDED
                      </span>
                      <h3>Join today’s queue</h3>
                      <dl>
                        <div>
                          <dt>Station</dt>
                          <dd>{message.proposal.stationName}</dd>
                        </div>
                        <div>
                          <dt>Operating date</dt>
                          <dd>{message.proposal.operatingDate}</dd>
                        </div>
                        <div>
                          <dt>Action</dt>
                          <dd>Issue one synthetic ticket</dd>
                        </div>
                        <div>
                          <dt>Valid until</dt>
                          <dd>{formatTime(message.proposal.expiresAt)} MYT</dd>
                        </div>
                      </dl>
                      <p>
                        No ticket has been issued by this proposal. Confirm only
                        if you want to join today’s queue at this station.
                      </p>
                      {pending === message.proposal.id &&
                      now < new Date(message.proposal.expiresAt).getTime() ? (
                        <div className={styles.proposalActions}>
                          <button
                            className={styles.primaryButton}
                            disabled={action.busy || Boolean(uncertainWrite)}
                            onClick={() => {
                              if (message.proposal) confirm(message.proposal);
                            }}
                          >
                            Confirm ticket <Icon name="check" size={16} />
                          </button>
                          <button
                            className={styles.secondaryButton}
                            disabled={action.busy}
                            onClick={() => {
                              if (message.proposal)
                                agent.decline(message.proposal.id);
                              setPending(null);
                              append({
                                role: "assistant",
                                text: "Proposal declined. No ticket was issued by this proposal. You can keep planning or ask again when you’re ready.",
                              });
                            }}
                          >
                            Decline
                          </button>
                        </div>
                      ) : (
                        <p className={styles.proposalClosed}>
                          {pending === message.proposal.id
                            ? "Proposal expired. Ask for a new proposal to continue."
                            : "This proposal is no longer pending."}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {action.busy && (
              <div className={styles.thinking} role="status">
                <span />
                <span />
                <span /> Checking your campus queue…
              </div>
            )}
          </div>
          {action.error && (
            <div className={styles.chatError} role="alert">
              <span>{action.error}</span>
              {retry ? (
                <button disabled={action.busy} onClick={() => ask(retry, true)}>
                  Retry message
                </button>
              ) : (
                <button
                  disabled={action.busy}
                  onClick={() => ask("Can I get a ticket now?")}
                >
                  New proposal
                </button>
              )}
              <Link href={href("/student")}>Use ordinary ticketing</Link>
            </div>
          )}
          <div className={styles.composerArea}>
            <form className={styles.composer} onSubmit={submit}>
              <label className={styles.srOnly} htmlFor="assistant-message">
                Message your assistant
              </label>
              <input
                id="assistant-message"
                maxLength={1000}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Tell me about your day…"
                autoComplete="off"
                disabled={agentAvailable === false}
              />
              <button
                type="submit"
                aria-label="Send message"
                disabled={
                  !input.trim() || action.busy || agentAvailable === false
                }
              >
                <Icon name="send" size={20} />
              </button>
            </form>
            <p>
              <Icon name="shield" size={13} /> You decide. AI never joins the
              queue without your confirmation.
            </p>
          </div>
        </section>
        <aside className={styles.assistantAside}>
          <section className={styles.whiteCard}>
            <span className={styles.sectionLabel}>START A CONVERSATION</span>
            <h2>What’s on your mind?</h2>
            <div className={styles.suggestions}>
              {suggestions.map((text, index) => (
                <button
                  key={text}
                  disabled={action.busy || agentAvailable === false}
                  onClick={() => ask(text)}
                >
                  <Icon
                    name={
                      index === 0 ? "users" : index === 3 ? "ticket" : "clock"
                    }
                    size={18}
                  />
                  <span>{text}</span>
                  <Icon name="chevron" size={14} />
                </button>
              ))}
            </div>
          </section>
          <section className={styles.assistantContext}>
            <Icon name="pin" />
            <strong>Your campus, right now</strong>
            <div>
              <span>
                {snapshot?.queue.stationName ?? "Campus Parcel Station"}
              </span>
              <p>
                {snapshot?.queue.waitingCount ?? "—"} waiting <span>·</span>{" "}
                Daily {hoursLabel(snapshot?.hours)}
              </p>
            </div>
            <p>
              {demo
                ? "Advice uses a synthetic queue and an assumed service duration. No real LLM or live campus service is connected."
                : "Queue data uses the HTTP service. Live Personal Agent and LLM integration are not enabled."}
            </p>
            <Freshness />
          </section>
          {agentAvailable === false && (
            <Link href={href("/student")} className={styles.secondaryButton}>
              Use ordinary ticketing
            </Link>
          )}
          <Link
            href={href("/student/ticket")}
            className={styles.secondaryButton}
          >
            View My Ticket <Icon name="arrow" size={18} />
          </Link>
        </aside>
      </div>
    </>
  );
}
