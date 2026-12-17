import {
  Alert,
  Badge,
  Button,
  Card,
  Container,
  Group,
  Loader,
  MultiSelect,
  NumberInput,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import type {
  RuleCondition,
  RuleDto,
  RuleInput,
} from "../../../../packages/core/src/rules/types";
import { api } from "../lib/api";
import { qk } from "../lib/keys";
import { invalidateInbox } from "../lib/rules";

const fields = [
  { value: "title", label: "Title" },
  { value: "body", label: "Feed body" },
  { value: "wordCount", label: "Feed word count" },
  { value: "author", label: "Author" },
  { value: "url", label: "Article URL" },
  { value: "images", label: "Feed body images" },
  { value: "thumbnail", label: "Thumbnail" },
];
function initialCondition(field: RuleCondition["field"]): RuleCondition {
  if (field === "images" || field === "thumbnail")
    return { field, operator: "has-none" };
  if (field === "wordCount") return { field, operator: "less", value: 200 };
  if (field === "author") return { field, operator: "is", value: "" };
  if (field === "url") return { field, operator: "contains", value: "" };
  return { field, operator: "contains", match: "any", value: "" };
}
function ConditionEditor({
  condition: c,
  index,
  onChange,
  onRemove,
}: {
  condition: RuleCondition;
  index: number;
  onChange: (c: RuleCondition) => void;
  onRemove: () => void;
}) {
  const patch = (value: Record<string, unknown>) =>
    onChange({ ...c, ...value } as RuleCondition);
  const operators =
    c.field === "wordCount"
      ? [
          ["less", "Less than"],
          ["greater", "Greater than"],
          ["between", "Between (inclusive)"],
        ]
      : c.field === "images" || c.field === "thumbnail"
        ? [
            ["has", "Has"],
            ["has-none", "Has none"],
          ]
        : c.field === "author"
          ? [
              ["is", "Is"],
              ["is-not", "Is not"],
              ["contains", "Contains"],
              ["missing", "Is missing"],
            ]
          : c.field === "url"
            ? [
                ["domain-is", "Domain is"],
                ["domain-is-not", "Domain is not"],
                ["contains", "Contains"],
                ["not-contains", "Does not contain"],
              ]
            : [
                ["contains", "Contains"],
                ["not-contains", "Does not contain"],
              ];
  return (
    <Card withBorder padding="sm">
      <Stack gap="sm">
        <Group justify="space-between">
          <Text size="sm" fw={600}>
            Condition {index + 1}
          </Text>
          <Button
            variant="subtle"
            color="red"
            size="compact-xs"
            onClick={onRemove}
            aria-label={`Remove condition ${index + 1}`}
          >
            Remove
          </Button>
        </Group>
        <Select
          label="Field"
          data={fields}
          value={c.field}
          allowDeselect={false}
          onChange={(v) =>
            v && onChange(initialCondition(v as RuleCondition["field"]))
          }
        />
        <Select
          label="Operator"
          data={operators.map(([value, label]) => ({
            value: value ?? "",
            label: label ?? "",
          }))}
          value={c.operator}
          allowDeselect={false}
          onChange={(v) =>
            v &&
            patch({
              operator: v,
              ...(v === "between"
                ? { upper: c.field === "wordCount" ? c.value : 200 }
                : {}),
            })
          }
        />
        {(c.field === "title" || c.field === "body") && (
          <Select
            label="Match text"
            value={c.match}
            allowDeselect={false}
            data={[
              { value: "any", label: "Any of these words" },
              { value: "all", label: "All of these words" },
              { value: "phrase", label: "Exact phrase" },
            ]}
            onChange={(v) => v && patch({ match: v })}
          />
        )}
        {c.field === "wordCount" ? (
          <>
            <NumberInput
              label={c.operator === "between" ? "Minimum words" : "Words"}
              value={c.value}
              min={0}
              allowDecimal={false}
              onChange={(v) => patch({ value: v })}
            />
            {c.operator === "between" && (
              <NumberInput
                label="Maximum words"
                value={c.upper ?? c.value}
                min={0}
                allowDecimal={false}
                onChange={(v) => patch({ upper: v })}
              />
            )}
          </>
        ) : "value" in c && c.operator !== "missing" ? (
          <TextInput
            label={
              c.field === "url" && c.operator.startsWith("domain-")
                ? "Domain (for example, example.com)"
                : "Text"
            }
            value={c.value}
            maxLength={500}
            onChange={(e) => patch({ value: e.currentTarget.value })}
          />
        ) : null}
      </Stack>
    </Card>
  );
}

export function RulesPage() {
  const [location] = useLocation();
  const rules = useQuery({ queryKey: qk.rules, queryFn: api.rules.list });
  const isNew = location === "/rules/new";
  const id =
    location.startsWith("/rules/") && !isNew ? location.slice(7) : undefined;
  if (rules.isPending)
    return (
      <Container py="xl">
        <Loader />
      </Container>
    );
  if (rules.isError)
    return (
      <Container py="xl">
        <Alert color="red">
          Couldn’t load rules.{" "}
          <Button onClick={() => void rules.refetch()}>Retry</Button>
        </Alert>
      </Container>
    );
  if (isNew) return <RuleEditor />;
  if (id) {
    const rule = rules.data.rules.find((r) => r.id === id);
    return rule ? (
      <RuleEditor rule={rule} />
    ) : (
      <Container py="xl">
        <Alert>
          Rule not found. <Link href="/rules">Back to rules</Link>
        </Alert>
      </Container>
    );
  }
  return <RuleList rules={rules.data.rules} />;
}
function RuleList({ rules }: { rules: RuleDto[] }) {
  const qc = useQueryClient();
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: async ({
      rule,
      remove,
    }: {
      rule: RuleDto;
      remove?: boolean;
    }) =>
      remove
        ? api.rules.remove(rule.id)
        : api.rules.save({ ...rule, enabled: !rule.enabled }, rule.id),
    onSuccess: async () => {
      setDeleteId(null);
      await qc.invalidateQueries({ queryKey: qk.rules });
      await invalidateInbox(qc);
    },
  });
  return (
    <Container size="sm" py="xl">
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Rules</Title>
          <Button component={Link} href="/rules/new">
            Create rule
          </Button>
        </Group>
        <Text c="dimmed">
          Exclude matching articles from Inbox. All and Unread still show
          everything.
        </Text>
        {!rules.length && (
          <Card withBorder>
            <Text>No rules yet. Create one to shape your Inbox.</Text>
          </Card>
        )}
        {mutation.isError && (
          <Alert color="red">{mutation.error.message}</Alert>
        )}
        {rules.map((rule) => (
          <Card key={rule.id} withBorder>
            <Stack gap="sm">
              <Group justify="space-between">
                <Text fw={600}>{rule.name}</Text>
                <Switch
                  label={`Enable ${rule.name}`}
                  checked={rule.enabled}
                  disabled={mutation.isPending}
                  onChange={() => mutation.mutate({ rule })}
                />
              </Group>
              <Text size="sm" c="dimmed">
                Match {rule.definition.mode} ·{" "}
                {rule.definition.conditions.length} conditions · Exclude from
                Inbox
              </Text>
              {!!rule.unavailableTargets.length && (
                <Alert color="yellow">
                  Unavailable targets: {rule.unavailableTargets.join(", ")}.
                  Edit this rule to select available feeds or folders.
                </Alert>
              )}
              <Group>
                <Button
                  component={Link}
                  href={`/rules/${rule.id}`}
                  variant="default"
                >
                  Edit
                </Button>
                <Button
                  variant="subtle"
                  color="red"
                  onClick={() => setDeleteId(rule.id)}
                >
                  Delete
                </Button>
              </Group>
              {deleteId === rule.id && (
                <Group>
                  <Text size="sm">Delete this rule?</Text>
                  <Button
                    color="red"
                    disabled={mutation.isPending}
                    onClick={() => mutation.mutate({ rule, remove: true })}
                  >
                    Confirm delete
                  </Button>
                  <Button variant="default" onClick={() => setDeleteId(null)}>
                    Cancel
                  </Button>
                </Group>
              )}
            </Stack>
          </Card>
        ))}
      </Stack>
    </Container>
  );
}
function RuleEditor({ rule }: { rule?: RuleDto }) {
  const search = useSearch();
  const params = new URLSearchParams(search);
  const [, navigate] = useLocation();
  const qc = useQueryClient();
  const subs = useQuery({
    queryKey: qk.subscriptions,
    queryFn: api.subscriptions.list,
  });
  const folders = useQuery({ queryKey: qk.folders, queryFn: api.folders.list });
  const [draft, setDraft] = useState<RuleInput>(
    () =>
      rule ?? {
        name: "",
        enabled: true,
        definition: {
          version: 1,
          scope: params.get("feed")
            ? { type: "feeds", ids: [params.get("feed") ?? ""] }
            : { type: "all" },
          mode: "all",
          conditions: [initialCondition("wordCount")],
        },
      },
  );
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const serialized = JSON.stringify(draft);
  const preview = useQuery({
    queryKey: ["rule-preview", serialized],
    queryFn: ({ signal }) => api.rules.preview(draft, signal),
    enabled: previewKey === serialized,
    retry: false,
  });
  const save = useMutation({
    mutationFn: () => api.rules.save(draft, rule?.id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: qk.rules });
      await invalidateInbox(qc);
      navigate("/rules");
    },
  });
  const definition = draft.definition;
  const setDefinition = (value: Partial<RuleInput["definition"]>) =>
    setDraft((d) => ({ ...d, definition: { ...d.definition, ...value } }));
  const changeCondition = (index: number, c: RuleCondition) =>
    setDefinition({
      conditions: definition.conditions.map((old, i) =>
        index === i ? c : old,
      ),
    });
  const targets =
    definition.scope.type === "feeds"
      ? (subs.data?.subscriptions ?? []).map((s) => ({
          value: s.feedId,
          label: s.displayTitle,
        }))
      : (folders.data?.folders ?? []).map((f) => ({
          value: f.id,
          label: f.name,
        }));
  if (definition.scope.type !== "all")
    for (const id of definition.scope.ids)
      if (!targets.some((t) => t.value === id))
        targets.push({ value: id, label: `Unavailable target ${id}` });
  const addCondition = (condition: RuleCondition) =>
    setDefinition({ conditions: [...definition.conditions, condition] });
  return (
    <Container size="sm" py="xl">
      <Stack>
        <Title order={2}>{rule ? "Edit rule" : "Create rule"}</Title>
        <Text c="dimmed">
          Exclude from Inbox when this rule matches. Feed body and length use
          original feed content; fetched full articles do not change matching.
        </Text>
        {!!rule?.unavailableTargets.length && (
          <Alert color="yellow">
            Unavailable targets match no articles. Remove or replace them to
            make this scope effective.
          </Alert>
        )}
        <TextInput
          label="Rule name"
          required
          maxLength={100}
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })}
        />
        <Switch
          label="Enabled"
          checked={draft.enabled}
          onChange={(e) =>
            setDraft({ ...draft, enabled: e.currentTarget.checked })
          }
        />
        <Select
          label="Apply to"
          value={definition.scope.type}
          allowDeselect={false}
          data={[
            { value: "all", label: "All feeds" },
            { value: "feeds", label: "Selected feeds" },
            { value: "folders", label: "Selected folders" },
          ]}
          onChange={(v) =>
            v &&
            setDefinition({
              scope:
                v === "all"
                  ? { type: "all" }
                  : { type: v as "feeds" | "folders", ids: [] },
            })
          }
        />
        {definition.scope.type !== "all" && (
          <MultiSelect
            label={definition.scope.type === "feeds" ? "Feeds" : "Folders"}
            searchable
            data={targets}
            value={definition.scope.ids}
            onChange={(ids) => {
              if (definition.scope.type !== "all")
                setDefinition({ scope: { ...definition.scope, ids } });
            }}
          />
        )}
        {(subs.isError || folders.isError) && (
          <Alert color="red">
            Couldn’t load feed or folder choices.{" "}
            <Button
              onClick={() => {
                void subs.refetch();
                void folders.refetch();
              }}
            >
              Retry
            </Button>
          </Alert>
        )}
        <Select
          label="Match"
          value={definition.mode}
          allowDeselect={false}
          data={[
            { value: "all", label: "All conditions" },
            { value: "any", label: "Any condition" },
          ]}
          onChange={(v) => v && setDefinition({ mode: v as "all" | "any" })}
        />
        <Text size="xs" c="dimmed">
          Text ignores capitalization. Word matching uses whole words. Images
          checks feed-body image markup; Thumbnail checks Sparkle’s stored
          splash image.
        </Text>
        {definition.conditions.map((c, index) => (
          <ConditionEditor
            // biome-ignore lint/suspicious/noArrayIndexKey: controlled stateless rows have no reorder action
            key={`${index}-${c.field}`}
            condition={c}
            index={index}
            onChange={(next) => changeCondition(index, next)}
            onRemove={() =>
              setDefinition({
                conditions: definition.conditions.filter((_, i) => i !== index),
              })
            }
          />
        ))}
        <Group>
          <Button
            variant="default"
            disabled={definition.conditions.length >= 20}
            onClick={() => addCondition(initialCondition("title"))}
          >
            Add condition
          </Button>
          {params.get("title") && (
            <Button
              variant="subtle"
              disabled={definition.conditions.length >= 20}
              onClick={() =>
                addCondition({
                  field: "title",
                  operator: "contains",
                  match: "phrase",
                  value: params.get("title") ?? "",
                })
              }
            >
              Use article title
            </Button>
          )}
          {params.get("author") && (
            <Button
              variant="subtle"
              disabled={definition.conditions.length >= 20}
              onClick={() =>
                addCondition({
                  field: "author",
                  operator: "is",
                  value: params.get("author") ?? "",
                })
              }
            >
              Use article author
            </Button>
          )}
        </Group>
        <Card withBorder>
          <Stack gap="sm">
            <Group>
              <Badge>Action</Badge>
              <Text>Exclude from Inbox</Text>
            </Group>
            <Button
              variant="light"
              loading={preview.isFetching}
              onClick={() => {
                if (previewKey === serialized) void preview.refetch();
                else setPreviewKey(serialized);
              }}
            >
              Preview matching articles
            </Button>
            {previewKey === serialized && preview.isError && (
              <Alert color="red">{preview.error.message}</Alert>
            )}
            {previewKey === serialized && preview.data && (
              <div aria-live="polite">
                <Text fw={600}>
                  {preview.data.total} existing articles match
                </Text>
                <Text size="xs" c="dimmed">
                  Includes read articles; other rules are ignored. Showing up to
                  20 newest.
                </Text>
                {preview.data.items.map((e) => (
                  <Text key={e.id} size="sm">
                    {e.title}
                  </Text>
                ))}
              </div>
            )}
          </Stack>
        </Card>
        {save.isError && <Alert color="red">{save.error.message}</Alert>}
        <Group>
          <Button loading={save.isPending} onClick={() => save.mutate()}>
            Save rule
          </Button>
          <Button component={Link} href="/rules" variant="default">
            Cancel
          </Button>
        </Group>
      </Stack>
    </Container>
  );
}
