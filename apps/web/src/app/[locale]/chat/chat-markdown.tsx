import { memo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import styles from "./chat-markdown.module.css";
import {personalizeChatMarkdown} from "@/lib/chat-personalization";
import {splitRedactionTokens} from "@/lib/chat-redaction-tokens";
import {RedactedText} from "./chat-redaction-inspector";

const disallowedElements = ["img"];

type TextNode = {type: string; value?: string; children?: TextNode[]; data?: {hName: string; hProperties: Record<string, string>}};
function localName(firstName: string | null, activeToken: string | null) {
  return () => (tree: TextNode) => {
    function visit(node: TextNode) {
      // Substitute visible text only; never inject a name into URLs, HTML or code.
      if (node.type === "text" && node.value) node.value = personalizeChatMarkdown(node.value, firstName);
      if (node.children) {
        node.children = node.children.flatMap(child => {
          visit(child);
          if (child.type !== "text" || !child.value) return [child];
          return splitRedactionTokens(child.value).map(part => part.token ? {
            type: "aegisToken", data: {hName: "mark", hProperties: {"data-chat-token": part.token,
              "data-selected": String(part.token === activeToken), className: "chat-redaction-token"}},
            children: [{type: "text", value: part.text}],
          } : {type: "text", value: part.text});
        });
      }
    }
    visit(tree);
  };
}

export const ChatMarkdown = memo(function ChatMarkdown({ content, firstName = null, activeToken = null }: { content: string; firstName?: string | null; activeToken?: string | null }) {
  return <div data-chat-markdown className={styles.content}>
    <ReactMarkdown remarkPlugins={[remarkGfm, localName(firstName, activeToken)]} skipHtml disallowedElements={disallowedElements} unwrapDisallowed
      components={{
        table: ({ children }) => <div className={styles.tableScroll}><table>{children}</table></div>,
        code: ({children, className}) => <code className={className}>{typeof children === "string"
          ? <RedactedText content={children} activeToken={activeToken} /> : children}</code>,
      }}>
      {content}
    </ReactMarkdown>
  </div>;
});
