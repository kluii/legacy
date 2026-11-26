/**
 * "Connect your agent" card (Account page): MCP config, onboarding prompt and
 * quickstart — pure presentation over the base URL and the account key (or the
 * {{KEY}} placeholder when no key was just revealed).
 */
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { useCopy } from '../../hooks/useCopy';
import { agentPrompt, agentQuickstart, mcpConfig } from '../../lib/agentPrompt';
import { t } from '../../lib/i18n';

export function AgentSetupCard({ baseUrl, accountKey }: { baseUrl: string; accountKey: string | null }) {
  const { copy } = useCopy();
  const key = accountKey ?? '{{KEY}}';
  const config = mcpConfig(baseUrl, key);
  const prompt = agentPrompt(baseUrl, key);
  const quickstart = agentQuickstart(baseUrl, key);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-[13px] font-medium text-ash">{t('account.agent')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm text-ash">{t('account.agent_hint')}</p>

        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13px] font-medium text-ash">{t('account.mcp_config')}</h3>
            <Button type="button" size="sm" variant="outline" onClick={() => void copy(config)}>
              {t('account.copy_config')}
            </Button>
          </div>
          <pre
            data-testid="mcp-config"
            className="overflow-x-auto rounded-md border border-border bg-canvas p-3 font-mono text-[13px] leading-relaxed text-foreground"
          >
            {config}
          </pre>
        </section>

        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13px] font-medium text-ash">{t('account.agent_prompt')}</h3>
            <Button type="button" size="sm" variant="outline" onClick={() => void copy(prompt)}>
              {t('account.copy_prompt')}
            </Button>
          </div>
          <pre
            data-testid="agent-prompt"
            className="overflow-x-auto whitespace-pre-wrap rounded-md border border-border bg-canvas p-3 font-mono text-[13px] leading-relaxed text-foreground"
          >
            {prompt}
          </pre>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-[13px] font-medium text-ash">{t('account.quickstart')}</h3>
          <pre className="overflow-x-auto rounded-md border border-border bg-canvas p-3 font-mono text-[13px] leading-relaxed text-foreground">
            {quickstart}
          </pre>
        </section>
      </CardContent>
    </Card>
  );
}
