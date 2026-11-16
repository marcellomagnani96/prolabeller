import type { SecurityToken } from "../../../shared/types";
import { Icon } from "../theme/Icon";

/** VoTT needs the project's security token in its settings to open a project created here. */
export function TokenNotice({ token, onClose }: { token: SecurityToken; onClose: () => void }) {
  return (
    <div className="modal-backdrop">
      <div className="modal">
        <h2>Project created</h2>
        <p>
          To open this project in VoTT too, add this security token in VoTT → Settings → Security Tokens. ProLabeller
          keeps a copy on this computer.
        </p>
        <div className="token-row">
          <span>Name</span>
          <code>{token.name}</code>
          <button onClick={() => navigator.clipboard.writeText(token.name)}><Icon name="clipboard" /> Copy</button>
        </div>
        <div className="token-row">
          <span>Key</span>
          <code>{token.key}</code>
          <button onClick={() => navigator.clipboard.writeText(token.key)}><Icon name="clipboard" /> Copy</button>
        </div>
        <div className="modal-buttons">
          <button className="primary" onClick={onClose}>
            <Icon name="ok" /> OK
          </button>
        </div>
      </div>
    </div>
  );
}
