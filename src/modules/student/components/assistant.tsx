"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useStudent, useStudentAction } from "../hooks/use-student";
import { useLocale } from "../i18n/provider";
import { StudentError, type TicketProposal } from "../types";
import type { MessageKey } from "../i18n/types";
import { Icon } from "./icon";
import { Freshness } from "./common";
import { AssistantMarkdown } from "./assistant-markdown";
import styles from "../student.module.css";
interface Message {
  id: number;
  role: "assistant" | "user";
  text: string;
  proposal?: TicketProposal;
}
const suggestions: MessageKey[] = [
  "assistant.prompt.queue",
  "assistant.prompt.class",
  "assistant.prompt.ticket",
];
export function StudentAssistant() {
  const {
    agent,
    clock,
    snapshot,
    uncertainWrite,
    href,
    demo,
    agentAvailable,
    agentIssueAvailable,
  } = useStudent();
  const { t, time, date, feedback, hours } = useLocale();
  const action = useStudentAction();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [now, setNow] = useState(() => clock.now().getTime());
  const [retry, setRetry] = useState<string | null>(null);
  const sequence = useRef(1);
  const scroll = useRef<HTMLDivElement>(null);
  const chat = useRef<HTMLElement>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(clock.now().getTime()), 1000);
    return () => clearInterval(timer);
  }, [clock]);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [messages, action.busy]);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const resize = () => {
      const element = chat.current;
      if (!element) return;
      const available =
        viewport.height - Math.max(0, element.getBoundingClientRect().top) - 86;
      element.style.setProperty(
        "--student-chat-height",
        `${Math.max(220, available)}px`,
      );
    };
    resize();
    viewport.addEventListener("resize", resize);
    return () => viewport.removeEventListener("resize", resize);
  }, []);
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
      async () => {
        try {
          return await agent.confirm(proposal.id);
        } catch (error) {
          if (!(
            error instanceof StudentError && error.code === "OUTCOME_UNKNOWN"
          ))
            setPending(null);
          throw error;
        }
      },
      (ticket) => {
        setPending(null);
        append({
          role: "assistant",
          text: t(demo ? "proposal.result" : "proposal.result.live", {
            number: ticket.displayNumber,
            status: t(`ticket.${ticket.status}`),
          }),
        });
      },
    );
  }
  return (
    <>
      <div className={styles.pageHeading}>
        <h1>{t("assistant.title")}</h1>
        <p>{t("assistant.subtitle")}</p>
      </div>
      <div className={styles.assistantGrid}>
        <section
          ref={chat}
          className={styles.chatCard}
          aria-labelledby="chat-heading"
        >
          <div className={styles.chatHeader}>
            <Icon name="spark" size={22} />
            <div>
              <h2 id="chat-heading">{t("assistant.entry")}</h2>
              <span>
                {t(
                  agentAvailable === false
                    ? "assistant.offline"
                    : "assistant.available",
                )}
              </span>
            </div>
            <small>
              {t(
                demo
                  ? "assistant.synthetic"
                  : agentAvailable === false
                    ? "assistant.unavailable"
                    : "assistant.liveBadge",
              )}
            </small>
          </div>
          <div
            ref={scroll}
            className={styles.chatLog}
            role="log"
            aria-label={t("assistant.log")}
            aria-live="polite"
            aria-relevant="additions"
          >
            <p className={styles.chatIntro}>
              {t(
                agentAvailable === false
                  ? "assistant.liveIntro"
                  : "assistant.welcome",
              )}
            </p>
            {messages.map((message) => (
              <div
                key={message.id}
                className={
                  message.role === "user"
                    ? styles.userMessage
                    : styles.assistantMessage
                }
              >
                <div
                  className={styles.messageBubble}
                  lang={/[\u3400-\u9fff]/.test(message.text) ? "zh-CN" : "en"}
                >
                  {message.role === "assistant" ? (
                    <AssistantMarkdown text={message.text} />
                  ) : (
                    message.text
                  )}
                </div>
                {message.proposal && (
                  <div className={styles.proposalCard}>
                    <p className={styles.label}>{t("proposal.label")}</p>
                    <h3>{t("proposal.title")}</h3>
                    <dl>
                      <div>
                        <dt>{t("station")}</dt>
                        <dd>{message.proposal.stationName}</dd>
                      </div>
                      <div>
                        <dt>{t("ticket.date")}</dt>
                        <dd>{date(message.proposal.operatingDate)}</dd>
                      </div>
                      <div>
                        <dt>{t("proposal.created")}</dt>
                        <dd>{time(message.proposal.createdAt)} MYT</dd>
                      </div>
                      <div>
                        <dt>{t("proposal.action")}</dt>
                        <dd>
                          {t(
                            agentIssueAvailable === false
                              ? "proposal.issue.live"
                              : "proposal.issue",
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>{t("proposal.until")}</dt>
                        <dd>{time(message.proposal.expiresAt)} MYT</dd>
                      </div>
                    </dl>
                    <p>
                      {t(
                        agentIssueAvailable === false
                          ? "proposal.note.live"
                          : "proposal.note",
                      )}
                    </p>
                    {pending === message.proposal.id &&
                    now < new Date(message.proposal.expiresAt).getTime() ? (
                      agentIssueAvailable === false ? (
                        <Link
                          href={href("/student")}
                          className={styles.secondaryButton}
                        >
                          {t("assistant.ordinary")}
                        </Link>
                      ) : (
                        <div className={styles.proposalActions}>
                          <button
                            className={styles.primaryButton}
                            disabled={action.busy || Boolean(uncertainWrite)}
                            onClick={() => {
                              if (message.proposal) confirm(message.proposal);
                            }}
                          >
                            {t("proposal.confirm")}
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
                                text: t("proposal.declined"),
                              });
                            }}
                          >
                            {t("proposal.decline")}
                          </button>
                        </div>
                      )
                    ) : (
                      <p className={styles.proposalClosed}>
                        {t(
                          pending === message.proposal.id
                            ? "proposal.expired"
                            : "proposal.inactive",
                        )}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ))}
            {action.busy && (
              <p className={styles.thinking} role="status">
                {t("assistant.thinking")}
              </p>
            )}
          </div>
          {action.error && (
            <div className={styles.chatError} role="alert">
              <span>{feedback(action.error)}</span>
              {retry ? (
                <button disabled={action.busy} onClick={() => ask(retry, true)}>
                  {t("assistant.retry")}
                </button>
              ) : (
                <button
                  disabled={action.busy}
                  onClick={() => ask(t("assistant.prompt.ticket"))}
                >
                  {t("assistant.new")}
                </button>
              )}
              <Link href={href("/student")}>{t("assistant.ordinary")}</Link>
            </div>
          )}
          <div className={styles.composerArea}>
            <div
              className={styles.suggestions}
              aria-label={t("assistant.prompts")}
            >
              {suggestions.map((key) => (
                <button
                  key={key}
                  disabled={action.busy || agentAvailable === false}
                  onClick={() => ask(t(key))}
                >
                  {t(key)}
                </button>
              ))}
            </div>
            <form className={styles.composer} onSubmit={submit}>
              <label className={styles.srOnly} htmlFor="assistant-message">
                {t("assistant.input")}
              </label>
              <input
                id="assistant-message"
                maxLength={demo ? 1000 : 500}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={t("assistant.placeholder")}
                autoComplete="off"
                disabled={agentAvailable === false}
              />
              <button
                type="submit"
                aria-label={t("assistant.send")}
                disabled={
                  !input.trim() || action.busy || agentAvailable === false
                }
              >
                <Icon name="send" size={20} />
              </button>
            </form>
            <p className={styles.smallNote}>{t("assistant.safety")}</p>
          </div>
        </section>
        <aside className={styles.assistantAside}>
          <h2>{t("assistant.context")}</h2>
          <p>
            <strong>{snapshot?.queue.stationName ?? "—"}</strong>
          </p>
          <p>
            {snapshot
              ? t("queue.people", { count: snapshot.queue.waitingCount })
              : "—"}
          </p>
          <p>{t("hours.short", { hours: hours(snapshot?.hours) })}</p>
          <p className={styles.smallNote}>
            {t(demo ? "assistant.demoNote" : "assistant.liveNote")}
          </p>
          <Freshness />
          {agentAvailable === false && (
            <Link href={href("/student")} className={styles.secondaryButton}>
              {t("assistant.ordinary")}
            </Link>
          )}
          <Link href={href("/student/ticket")} className={styles.textLink}>
            {t("assistant.view")}
            <Icon name="arrow" size={16} />
          </Link>
        </aside>
      </div>
    </>
  );
}
