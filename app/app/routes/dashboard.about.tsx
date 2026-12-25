import type { CSSProperties } from "react";
import type { Route } from "./+types/dashboard.about";
import type { ContentItem, Member } from "~/lib/types";
import { requireActiveUser } from "../lib/auth.server";
import ReactMarkdown from 'react-markdown';
import { PageHeader, Card, Alert, UserAvatar, Badge } from "~/components/ui";
import { getCloudflareContext } from "~/lib/router-context";
import {
  BookOpenIcon,
  RocketLaunchIcon,
  ClipboardDocumentListIcon,
  UserGroupIcon,
  ShieldCheckIcon,
} from "@heroicons/react/24/outline";

function firstNameKey(name: string | null): string {
  return (name || "").trim().split(/\s+/)[0]?.toLowerCase() || "";
}

export async function loader({ request, context }: Route.LoaderArgs) {
  await requireActiveUser(request, context);
  const db = getCloudflareContext(context).env.DB;

  const [contentResult, membersResult] = await Promise.all([
    db.prepare('SELECT * FROM site_content ORDER BY id ASC').all(),
    db
      .prepare('SELECT id, email, name, picture, is_admin, meat_fact FROM users WHERE status = ?')
      .bind('active')
      .all(),
  ]);

  const members = ((membersResult.results || []) as unknown as Member[])
    .slice()
    .sort((a, b) => firstNameKey(a.name).localeCompare(firstNameKey(b.name)));

  return {
    content: (contentResult.results || []) as unknown as ContentItem[],
    members,
  };
}

export default function AboutPage({ loaderData }: Route.ComponentProps) {
  const { content, members } = loaderData;

  return (
    <main className="page-main">
      <div
        className="dashboard-section"
        style={{ '--section-delay': '20ms' } as CSSProperties}
      >
        <PageHeader
          title="About Meatup.Club"
          description="Everything you need to know about our quarterly steakhouse adventures"
        />
      </div>

      <section
        className="page-section dashboard-section"
        style={{ '--section-delay': '40ms' } as CSSProperties}
      >
        <h2 className="section-heading mb-4">
          Members ({members.length})
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {members.map((member) => (
            <Card key={member.id} hover className="p-4">
              <div className="flex items-start gap-3">
                <UserAvatar
                  src={member.picture}
                  name={member.name}
                  email={member.email}
                  size="sm"
                />
                <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-foreground">
                      {member.name || 'No name'}
                    </h3>
                    {member.is_admin ? (
                      <Badge variant="accent">Admin</Badge>
                    ) : null}
                  </div>
                  {member.meat_fact && (
                    <p className="mt-1 text-sm text-muted-foreground">{member.meat_fact}</p>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      </section>

      <div
        className="space-y-8 dashboard-section"
        style={{ '--section-delay': '150ms' } as CSSProperties}
      >
        {content.map((item: ContentItem) => (
          <Card key={item.id}>
            <h2 className="section-heading mb-4 flex items-center gap-2">
              <span className="w-6 h-6 text-accent">
                {item.key === 'description' && <BookOpenIcon className="w-6 h-6" />}
                {item.key === 'goals' && <RocketLaunchIcon className="w-6 h-6" />}
                {item.key === 'guidelines' && <ClipboardDocumentListIcon className="w-6 h-6" />}
                {item.key === 'membership' && <UserGroupIcon className="w-6 h-6" />}
                {item.key === 'safety' && <ShieldCheckIcon className="w-6 h-6" />}
              </span>
              {item.title}
            </h2>
            <div className="prose prose-gray max-w-none text-muted-foreground leading-relaxed">
              <ReactMarkdown
                components={{
                  ul: ({ children }) => <ul className="space-y-2 list-disc ml-6">{children}</ul>,
                  ol: ({ children }) => <ol className="space-y-2 list-decimal ml-6">{children}</ol>,
                  li: ({ children }) => <li className="text-muted-foreground">{children}</li>,
                  p: ({ children }) => <p className="mb-3">{children}</p>,
                  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
                  em: ({ children }) => <em className="italic">{children}</em>,
                  h1: ({ children }) => <h1 className="text-2xl font-bold mb-3 text-foreground">{children}</h1>,
                  h2: ({ children }) => <h2 className="text-xl font-bold mb-2 text-foreground">{children}</h2>,
                  h3: ({ children }) => <h3 className="text-lg font-semibold mb-2 text-foreground">{children}</h3>,
                }}
              >
                {item.content}
              </ReactMarkdown>
            </div>
          </Card>
        ))}
      </div>

      <div
        className="dashboard-section"
        style={{ '--section-delay': '250ms' } as CSSProperties}
      >
        <Alert variant="info" className="mt-8">
          <h3 className="font-semibold mb-2">Questions or Suggestions?</h3>
          <p className="text-sm">
            Have ideas for improving Meatup.Club? Reach out to an admin or submit feedback through the dashboard.
          </p>
        </Alert>
      </div>
    </main>
  );
}
