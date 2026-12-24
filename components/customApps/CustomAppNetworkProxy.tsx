// 联网代理：网页版的 App 经用户自己的代理访问不允许跨域的服务。填地址和密钥，或用一枚 Cloudflare API Token 一键部署。
// 只在网页版出现（入口在应用管理列表页）。设计见 docs/custom-apps.md。
// 两项都填好、或都清空才写进设置，填了一半的只留在页面上（同 docs/api-slots.md 的自动保存）。
import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight } from '@phosphor-icons/react';
import { useOS } from '../../context/OSContext';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { isCustomAppProxyUrl, readCustomAppProxySettings, saveCustomAppProxySettings, type CustomAppProxySettings } from '../../utils/customApps/networkProxy';
import { probeCustomAppProxy } from '../../utils/customApps/networkSend';
import { deployNetworkProxy } from '../../utils/customApps/proxyDeploy';
import type { CfAccount } from '../../utils/cfProvision';
import { MODAL_PRIMARY_BUTTON_CLASS, MODAL_SECONDARY_BUTTON_CLASS } from '../os/Modal';
import { FIELD_CLASS, FIELD_HELP_CLASS, FIELD_LABEL_CLASS } from '../os/fieldStyles';
import { ApiInput, ApiSecretInput } from '../settings/ApiInput';

const CF_TOKEN_URL = 'https://dash.cloudflare.com/profile/api-tokens';
const card = 'rounded-2xl bg-white border border-slate-100 p-4';

/** 还差什么；空串是可以存了（两项都填好，或都是空的）。 */
const PROXY_PROBLEM = { old: '代理版本过旧，请重新部署', 'bad-key': '代理密钥有误', unreachable: '无法连接该代理' } as const;

const problemOf = ({ url, key }: CustomAppProxySettings): string => {
  if (!url.trim() && !key.trim()) return '';
  if (!url.trim()) return '请填写代理 URL';
  if (!isCustomAppProxyUrl(url)) return '代理 URL 格式有误';
  return key.trim() ? '' : '请填写代理密钥';
};

const CustomAppNetworkProxy: React.FC = () => {
  const { addToast } = useOS();
  const { requestConfirm, confirmDialog } = useConfirmDialog();
  const [draft, setDraft] = useState(readCustomAppProxySettings);
  const [problem, setProblem] = useState('');

  const [token, setToken] = useState('');
  // null：没在部署
  const [step, setStep] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [accounts, setAccounts] = useState<CfAccount[] | null>(null);
  const [accountId, setAccountId] = useState('');
  const [needsSubdomain, setNeedsSubdomain] = useState(false);
  const [subdomain, setSubdomain] = useState('');
  const [error, setError] = useState('');
  const controllerRef = useRef<AbortController | null>(null);
  // 选账号、起子域名都要再点一次部署，替换现有代理只问一遍
  const replaceConfirmed = useRef(false);
  const deploying = step !== null;

  const commit = (next: CustomAppProxySettings) => {
    const missing = problemOf(next);
    setProblem(missing);
    if (missing) return;
    const before = readCustomAppProxySettings();
    try {
      saveCustomAppProxySettings(next);
    } catch (error) {
      console.warn('[custom-app proxy] 保存设置失败', error);
      addToast('保存失败，请稍后重试', 'error');
      return;
    }
    const saved = readCustomAppProxySettings();
    setDraft(saved);
    if (saved.url === before.url && saved.key === before.key) return;
    addToast('已保存', 'success');
    // 手动填的可能是以前部署的旧版代理：它会跟随跳转，联网时不会用它，这里先告诉用户
    if (saved.url) void probeCustomAppProxy(saved).then((state) => {
      const current = readCustomAppProxySettings();
      if (alive.current && state !== 'ok' && current.url === saved.url && current.key === saved.key) setProblem(PROXY_PROBLEM[state]);
    });
  };
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  // 离开页面：填好但没失焦的地址补存一次，部署中止
  const latest = useRef({ draft, commit });
  latest.current = { draft, commit };
  useEffect(() => () => {
    latest.current.commit(latest.current.draft);
    controllerRef.current?.abort();
  }, []);

  const changeToken = (next: string) => {
    setToken(next.trim());
    setAccounts(null);
    setAccountId('');
    setNeedsSubdomain(false);
    setSubdomain('');
    setError('');
    replaceConfirmed.current = false;
  };

  const deploy = async (account: string) => {
    const saved = readCustomAppProxySettings();
    if ((saved.url || saved.key) && !replaceConfirmed.current && !(await requestConfirm({
      title: '重新部署代理？',
      message: '将生成新的代理密钥，并替换当前的代理 URL 与密钥。其他使用该代理的配置需同步更新。',
      confirmText: '部署',
      variant: 'warning',
    }))) return;
    replaceConfirmed.current = true;
    const controller = new AbortController();
    controllerRef.current = controller;
    setAccountId(account);
    setError('');
    setStep('部署中…');
    try {
      const result = await deployNetworkProxy({
        token,
        accountId: account || undefined,
        desiredSubdomain: subdomain.trim() || undefined,
        onProgress: ({ message }) => setStep(message),
        onUploaded: (deployed) => {
          saveCustomAppProxySettings(deployed);
          setDraft(readCustomAppProxySettings());
          setProblem('');
        },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (!result.ok) {
        if (result.code === 'ACCOUNT_AMBIGUOUS') {
          setAccounts(result.accounts ?? []);
          return;
        }
        if (result.code === 'SUBDOMAIN_MISSING' || result.code === 'SUBDOMAIN_TAKEN') setNeedsSubdomain(true);
        setError(result.message);
        return;
      }
      changeToken('');
      addToast('代理已部署', 'success');
    } catch (error) {
      if (controller.signal.aborted) return; // 用户取消的
      console.warn('[custom-app proxy] 部署失败', error);
      setError('部署失败，请稍后重试');
    } finally {
      setStep(null);
      setCancelling(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
      <section className={`${card} space-y-3`}>
        <div>
          <p className={FIELD_LABEL_CLASS}>代理 URL</p>
          <ApiInput
            aria-label="代理 URL"
            inputMode="url"
            value={draft.url}
            disabled={deploying}
            onChange={(event) => { setDraft({ ...draft, url: event.target.value }); setProblem(''); }}
            onBlur={() => commit(draft)}
            className={FIELD_CLASS}
          />
        </div>
        <div>
          <p className={FIELD_LABEL_CLASS}>代理密钥</p>
          <ApiSecretInput
            aria-label="代理密钥"
            value={draft.key}
            disabled={deploying}
            onApply={(key) => { const next = { ...draft, key: key.trim() }; setDraft(next); commit(next); }}
            className={`${FIELD_CLASS} text-left`}
          />
        </div>
        {problem
          ? <p role="alert" className="mx-1 text-xs text-red-600">{problem}</p>
          : <p className={FIELD_HELP_CLASS}>配置后，App 的联网请求均经该代理转发</p>}
      </section>

      <section className={`${card} space-y-3`}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xs font-bold text-slate-500">一键部署</h2>
          <a href={CF_TOKEN_URL} target="_blank" rel="noreferrer" className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] inline-flex items-center gap-1 text-xs font-bold text-primary-text">
            前往 Cloudflare 创建 Token<ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </div>
        <div>
          <ApiSecretInput
            aria-label="Cloudflare API Token"
            value={token}
            disabled={deploying}
            onApply={changeToken}
            placeholder="粘贴 Cloudflare API Token"
            className={`${FIELD_CLASS} text-left`}
          />
          <p className={FIELD_HELP_CLASS}>所需权限：Workers Scripts（Read、Edit）、Account Settings（Read）</p>
        </div>

        {accounts && (
          <div className="space-y-1.5">
            <p className="text-xs font-bold text-slate-600">该 Token 可用于多个账号，请选择目标账号</p>
            {accounts.map((account) => (
              <button
                key={account.id}
                disabled={deploying}
                aria-pressed={account.id === accountId}
                onClick={() => void deploy(account.id)}
                className={`w-full truncate rounded-xl px-3 py-2.5 text-left text-xs font-bold active:scale-[0.98] transition-transform disabled:opacity-50 ${account.id === accountId ? 'bg-primary-light text-primary-text' : 'bg-slate-100 text-slate-600'}`}
              >
                {account.name}
              </button>
            ))}
          </div>
        )}

        {needsSubdomain && (
          <div>
            <p className={FIELD_LABEL_CLASS}>为该账号设置 workers.dev 子域名</p>
            <ApiInput
              aria-label="workers.dev 子域名"
              value={subdomain}
              disabled={deploying}
              onChange={(event) => setSubdomain(event.target.value)}
              placeholder="例如 my-name（须全局唯一）"
              className={FIELD_CLASS}
            />
            <p className={FIELD_HELP_CLASS}>该账号下所有 Worker 共用此子域名，设定后不便更改</p>
          </div>
        )}

        <button
          onClick={() => void deploy(accountId)}
          disabled={deploying || !token || (!!accounts && !accountId) || (needsSubdomain && !subdomain.trim())}
          className={MODAL_PRIMARY_BUTTON_CLASS}
        >
          {step ?? '开始部署'}
        </button>
        {deploying && (
          <button
            onClick={() => { setCancelling(true); controllerRef.current?.abort(); }}
            disabled={cancelling}
            className={MODAL_SECONDARY_BUTTON_CLASS}
          >
            {cancelling ? '正在取消…' : '取消'}
          </button>
        )}
        {error && <p role="alert" className="mx-1 whitespace-pre-line text-xs leading-relaxed text-red-600">{error}</p>}
        <p className={FIELD_HELP_CLASS}>Token 与新密钥将经官方网络代理转发一次，Token 不予保存</p>
      </section>
      {confirmDialog}
    </div>
  );
};

export default CustomAppNetworkProxy;
