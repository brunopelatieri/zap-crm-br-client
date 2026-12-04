import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { WacrmClient } from '../client.js';
import { loadConfig } from '../config.js';
import {
  NON_CORE_TOOLSETS,
  RESOURCE_TOOLSETS,
  TOOLSET_VALUES,
  parseToolsets,
  type OptIns,
  type ResourceToolset,
  type ToolCategory,
} from '../toolsets.js';
import { confirmField, expectedNameField } from './confirm.js';
import { defineTool, type ToolDefinition } from './define.js';
import { ALL_TOOLS, registerTools, selectTools } from './index.js';
import { jsonResult } from './shared.js';

// The 11 tools that existed before SPEC 090, by the opt-in they need.
// Written out by hand on purpose: the test must not derive its
// expectation from the code under test.
const CORE_READ = [
  'whoami',
  'list_contacts',
  'get_contact',
  'list_conversations',
  'get_conversation',
  'list_messages',
  'get_broadcast',
];
const CORE_WRITE = ['send_message', 'create_contact', 'update_contact'];
const CORE_BROADCAST = ['send_broadcast'];

const NO_OPT_INS: OptIns = {
  writes: false,
  config: false,
  deletes: false,
  broadcasts: false,
};

/** All 16 combinations of the four opt-ins. */
const OPT_IN_COMBOS: OptIns[] = Array.from({ length: 16 }, (_, i) => ({
  writes: Boolean(i & 1),
  config: Boolean(i & 2),
  deletes: Boolean(i & 4),
  broadcasts: Boolean(i & 8),
}));

function expectedCore(optIns: OptIns): string[] {
  return [
    ...CORE_READ,
    ...(optIns.writes ? CORE_WRITE : []),
    ...(optIns.broadcasts ? CORE_BROADCAST : []),
  ].sort();
}

// Tools of the resource toolsets (SPEC 090 F2–F7), by toolset and
// category, also by hand. Each phase adds its own entries here.
const RESOURCE_TOOLS: Record<
  Exclude<ResourceToolset, 'core'>,
  Partial<Record<ToolCategory, string[]>>
> = {
  contacts: {
    write: ['add_contact_tags', 'remove_contact_tag', 'set_contact_consent'],
    delete: ['delete_contact'],
  },
  broadcasts: {
    read: ['list_broadcasts'],
    write: [
      'create_broadcast_draft',
      'update_broadcast_draft',
      'cancel_broadcast',
    ],
    delete: ['delete_broadcast_draft'],
    broadcast: ['schedule_broadcast', 'send_broadcast_draft'],
  },
  forms: {
    read: [
      'list_forms',
      'get_form',
      'get_form_schema',
      'list_form_responses',
      'get_form_response',
    ],
    config: [
      'create_form',
      'update_form',
      'update_form_fields',
      'publish_form',
      'unpublish_form',
      'archive_form',
      'restore_form',
      'duplicate_form',
    ],
    write: ['create_form_link'],
    delete: ['delete_form', 'delete_form_responses'],
  },
  automations: {
    read: ['list_automations', 'get_automation', 'get_automation_schema'],
    config: [
      'create_automation',
      'update_automation',
      'duplicate_automation',
      'activate_automation',
      'deactivate_automation',
    ],
    delete: ['delete_automation'],
  },
  flows: {
    read: [
      'list_flows',
      'get_flow',
      'list_flow_runs',
      'list_flow_templates',
      'get_flow_schema',
    ],
    config: ['create_flow', 'update_flow', 'activate_flow', 'deactivate_flow'],
    delete: ['delete_flow'],
  },
  agent: {
    read: [
      'get_agent',
      'list_prompt_versions',
      'list_knowledge_documents',
      'get_knowledge_document',
      'search_knowledge',
      'get_agent_tools',
      'list_agent_examples',
    ],
    config: [
      'update_agent',
      'restore_prompt_version',
      'test_agent',
      'create_knowledge_document',
      'update_knowledge_document',
      'reindex_knowledge_document',
      'update_agent_tools',
      'create_agent_example',
      'update_agent_example',
    ],
    delete: ['delete_knowledge_document', 'delete_agent_example'],
  },
};

// account:read catalogues (F2): in every toolset except core (P-17).
const CATALOG_TOOLS = [
  'list_templates',
  'list_tags',
  'list_custom_fields',
  'list_pipelines',
  'list_members',
];

const OPT_IN_OF: Record<Exclude<ToolCategory, 'read'>, keyof OptIns> = {
  write: 'writes',
  config: 'config',
  delete: 'deletes',
  broadcast: 'broadcasts',
};

/** Every tool expected for these toolsets and opt-ins, sorted. */
function expectedTools(
  toolsets: ReadonlySet<ResourceToolset>,
  optIns: OptIns
): string[] {
  const names = expectedCore(optIns);
  let anyResource = false;
  for (const [toolset, byCategory] of Object.entries(RESOURCE_TOOLS)) {
    if (!toolsets.has(toolset as ResourceToolset)) continue;
    anyResource = true;
    for (const [category, list] of Object.entries(byCategory)) {
      if (
        category === 'read' ||
        optIns[OPT_IN_OF[category as Exclude<ToolCategory, 'read'>]]
      ) {
        names.push(...(list ?? []));
      }
    }
  }
  if (anyResource) names.push(...CATALOG_TOOLS);
  return names.sort();
}

const label = (o: OptIns) =>
  Object.entries(o)
    .filter(([, on]) => on)
    .map(([k]) => k)
    .join('+') || 'none';

async function listedTools(
  toolsets: string | undefined,
  optIns: OptIns
): Promise<Awaited<ReturnType<Client['listTools']>>['tools']> {
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  const api = new WacrmClient(
    { baseUrl: 'https://crm.test', apiKey: 'k' },
    {
      fetch: () => {
        throw new Error('no network in registration tests');
      },
    }
  );
  registerTools(server, api, { toolsets: parseToolsets(toolsets), optIns });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await client.connect(clientSide);
  const { tools } = await client.listTools();
  await client.close();
  return tools;
}

describe('tool registration (SPEC 090 §8)', () => {
  it('core holds exactly the 11 pre-SPEC tools, only in core', () => {
    const core = ALL_TOOLS.filter((t) => t.toolsets.includes('core'));
    expect(core.map((t) => t.name).sort()).toEqual(
      [...CORE_READ, ...CORE_WRITE, ...CORE_BROADCAST].sort()
    );
    for (const t of core) expect(t.toolsets, t.name).toEqual(['core']);
  });

  it('the catalogue holds exactly the tools listed here, each once', () => {
    const resource = Object.values(RESOURCE_TOOLS).flatMap((byCategory) =>
      Object.values(byCategory).flat()
    );
    expect(ALL_TOOLS.map((t) => t.name).sort()).toEqual(
      [
        ...CORE_READ,
        ...CORE_WRITE,
        ...CORE_BROADCAST,
        ...resource,
        ...CATALOG_TOOLS,
      ].sort()
    );
    expect(new Set(ALL_TOOLS.map((t) => t.name)).size).toBe(ALL_TOOLS.length);
  });

  for (const value of [undefined, ...TOOLSET_VALUES, 'contacts,forms']) {
    for (const optIns of OPT_IN_COMBOS) {
      it(`toolsets=${value ?? '(unset)'} opt-ins=${label(optIns)} selects exactly the expected tools`, () => {
        const names = selectTools({
          toolsets: parseToolsets(value),
          optIns,
        }).map((t) => t.name);
        expect(names.sort()).toEqual(
          expectedTools(parseToolsets(value), optIns)
        );
      });
    }
  }

  for (const optIns of OPT_IN_COMBOS) {
    it(`over MCP, opt-ins=${label(optIns)} lists exactly the expected tools`, async () => {
      const tools = await listedTools('all', optIns);
      expect(tools.map((t) => t.name).sort()).toEqual(
        expectedTools(parseToolsets('all'), optIns)
      );
    });
  }

  it('without any opt-in, every listed tool is read-only', async () => {
    const tools = await listedTools('all', NO_OPT_INS);
    expect(tools.length).toBe(
      expectedTools(parseToolsets('all'), NO_OPT_INS).length
    );
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(true);
    }
  });

  it('the environment decides: no opt-in variable means read-only', () => {
    const config = loadConfig({
      ZAPCRM_BASE_URL: 'https://crm.test',
      ZAPCRM_API_KEY: 'k',
      ZAPCRM_TOOLSETS: 'all',
    });
    const names = selectTools(config).map((t) => t.name);
    expect(names.sort()).toEqual(
      expectedTools(parseToolsets('all'), NO_OPT_INS)
    );
  });

  it('tools that need confirmation are destructive and expose confirm', async () => {
    const tools = await listedTools('all', {
      writes: true,
      config: true,
      deletes: true,
      broadcasts: true,
    });
    for (const def of ALL_TOOLS) {
      const listed = tools.find((t) => t.name === def.name)!;
      expect(listed, def.name).toBeDefined();
      if (def.confirmation === 'none') {
        expect(listed.inputSchema.properties ?? {}).not.toHaveProperty(
          'confirm'
        );
      } else {
        expect(listed.annotations?.destructiveHint, def.name).toBe(true);
        expect(listed.inputSchema.properties).toHaveProperty('confirm');
        // Optional, so the call without it reaches the gate and gets
        // the summary instead of a schema error.
        expect(listed.inputSchema.required ?? []).not.toContain('confirm');
      }
    }
    expect(
      ALL_TOOLS.find((t) => t.name === 'send_broadcast')?.confirmation
    ).toBe('confirm');
  });
});

describe('resource toolsets (filled in F2–F7)', () => {
  const run = async () => jsonResult({});
  const fake: ToolDefinition[] = [
    defineTool({
      name: 'fake_list_forms',
      toolset: 'forms',
      category: 'read',
      title: 't',
      description: 'd',
      inputSchema: {},
      run,
    }),
    defineTool({
      name: 'fake_publish_form',
      toolset: 'forms',
      category: 'config',
      confirmation: 'confirm',
      title: 't',
      description: 'd',
      inputSchema: { confirm: confirmField },
      run,
    }),
    defineTool({
      name: 'fake_delete_contact',
      toolset: 'contacts',
      category: 'delete',
      title: 't',
      description: 'd',
      inputSchema: {
        id: z.string(),
        expected_name: expectedNameField,
        confirm: confirmField,
      },
      run,
    }),
    defineTool({
      name: 'fake_draft_broadcast',
      toolset: 'broadcasts',
      category: 'write',
      title: 't',
      description: 'd',
      inputSchema: {},
      run,
    }),
  ];

  const pick = (toolsets: string | undefined, optIns: Partial<OptIns> = {}) =>
    selectTools(
      {
        toolsets: parseToolsets(toolsets),
        optIns: { ...NO_OPT_INS, ...optIns },
      },
      fake
    )
      .map((t) => t.name)
      .sort();

  it('hold exactly the tools listed here, with their category', () => {
    for (const toolset of RESOURCE_TOOLSETS) {
      if (toolset === 'core') continue;
      const own = ALL_TOOLS.filter(
        (t) => t.toolsets.length === 1 && t.toolsets[0] === toolset
      );
      const expected = Object.entries(RESOURCE_TOOLS[toolset]).flatMap(
        ([category, list]) => (list ?? []).map((name) => `${name}:${category}`)
      );
      expect(own.map((t) => `${t.name}:${t.category}`).sort(), toolset).toEqual(
        expected.sort()
      );
    }
    for (const name of CATALOG_TOOLS) {
      const tool = ALL_TOOLS.find((t) => t.name === name)!;
      expect(tool.category, name).toBe('read');
      expect([...tool.toolsets].sort(), name).toEqual(
        [...NON_CORE_TOOLSETS].sort()
      );
    }
  });

  it('a toolset that is not selected registers nothing', () => {
    expect(
      pick(undefined, { config: true, deletes: true, writes: true })
    ).toEqual([]);
  });

  it('a selected toolset still needs the opt-in of each category', () => {
    expect(pick('forms')).toEqual(['fake_list_forms']);
    expect(pick('forms', { config: true })).toEqual([
      'fake_list_forms',
      'fake_publish_form',
    ]);
    expect(pick('contacts')).toEqual([]);
    expect(pick('contacts', { writes: true, config: true })).toEqual([]);
    expect(pick('contacts', { deletes: true })).toEqual([
      'fake_delete_contact',
    ]);
    expect(pick('broadcasts', { broadcasts: true })).toEqual([]);
    expect(pick('broadcasts', { writes: true })).toEqual([
      'fake_draft_broadcast',
    ]);
    expect(
      pick('all', {
        writes: true,
        config: true,
        deletes: true,
        broadcasts: true,
      })
    ).toEqual(fake.map((t) => t.name).sort());
  });

  it('derives the annotations from category and confirmation', () => {
    const byName = Object.fromEntries(fake.map((t) => [t.name, t]));
    expect(byName.fake_list_forms.annotations.readOnlyHint).toBe(true);
    expect(byName.fake_publish_form.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
    });
    expect(byName.fake_delete_contact.confirmation).toBe('confirm_name');
    expect(byName.fake_delete_contact.annotations.destructiveHint).toBe(true);
  });
});

describe('tools in several toolsets (P-17)', () => {
  // Stand-in for an account:read catalogue tool (F2 creates the real
  // ones): declared in every toolset except core.
  const catalogue = defineTool({
    name: 'fake_list_tags',
    toolset: NON_CORE_TOOLSETS,
    category: 'read',
    title: 't',
    description: 'd',
    inputSchema: {},
    run: async () => jsonResult({}),
  });
  const tools = [...ALL_TOOLS, catalogue];
  const names = (toolsets: string | undefined) =>
    selectTools(
      { toolsets: parseToolsets(toolsets), optIns: NO_OPT_INS },
      tools
    ).map((t) => t.name);

  it('declares every resource toolset and not core', () => {
    expect([...catalogue.toolsets].sort()).toEqual([
      'agent',
      'automations',
      'broadcasts',
      'contacts',
      'flows',
      'forms',
    ]);
  });

  it('core alone keeps exactly the 11 original tools (no catalogue)', () => {
    expect(names(undefined).sort()).toEqual([...CORE_READ].sort());
    expect(names('core')).not.toContain('fake_list_tags');
  });

  for (const toolset of NON_CORE_TOOLSETS) {
    it(`appears, once, when ${toolset} is on`, () => {
      const listed = names(toolset);
      expect(listed.filter((n) => n === 'fake_list_tags')).toHaveLength(1);
      expect(listed.sort()).toEqual(
        [
          ...expectedTools(parseToolsets(toolset), NO_OPT_INS),
          'fake_list_tags',
        ].sort()
      );
    });
  }

  it('is registered once over MCP when several of its toolsets are on', async () => {
    const server = new McpServer({ name: 'test', version: '0.0.0' });
    const api = new WacrmClient({ baseUrl: 'https://crm.test', apiKey: 'k' });
    const selected = selectTools(
      { toolsets: parseToolsets('all'), optIns: NO_OPT_INS },
      tools
    );
    for (const tool of selected) tool.register(server, api);
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: 'test-client', version: '0.0.0' });
    await client.connect(clientSide);
    const listed = (await client.listTools()).tools.map((t) => t.name);
    await client.close();
    expect(listed.filter((n) => n === 'fake_list_tags')).toHaveLength(1);
  });

  it('still needs the opt-in of its category', () => {
    const writer = defineTool({
      name: 'fake_tag_contact',
      toolset: ['contacts', 'automations'],
      category: 'write',
      title: 't',
      description: 'd',
      inputSchema: {},
      run: async () => jsonResult({}),
    });
    const pick = (writes: boolean) =>
      selectTools(
        {
          toolsets: parseToolsets('automations'),
          optIns: { ...NO_OPT_INS, writes },
        },
        [writer]
      ).map((t) => t.name);
    expect(pick(false)).toEqual([]);
    expect(pick(true)).toEqual(['fake_tag_contact']);
  });

  it('dedupes repeated toolsets and refuses an empty list', () => {
    const base = {
      category: 'read' as const,
      title: 't',
      description: 'd',
      inputSchema: {},
      run: async () => jsonResult({}),
    };
    expect(
      defineTool({ ...base, name: 'dup', toolset: ['forms', 'forms'] }).toolsets
    ).toEqual(['forms']);
    expect(() => defineTool({ ...base, name: 'none', toolset: [] })).toThrow(
      /at least one toolset/
    );
  });
});

describe('defineTool invariants (M-4)', () => {
  const base = {
    toolset: 'core' as const,
    title: 't',
    description: 'd',
    run: async () => jsonResult({}),
  };

  it('refuses a delete tool without confirm and expected_name', () => {
    expect(() =>
      defineTool({
        ...base,
        name: 'bad_delete',
        category: 'delete',
        inputSchema: { confirm: confirmField },
      })
    ).toThrow(/expected_name/);
    expect(() =>
      defineTool({
        ...base,
        name: 'bad_delete2',
        category: 'delete',
        confirmation: 'confirm',
        inputSchema: {
          confirm: confirmField,
          expected_name: expectedNameField,
        },
      })
    ).toThrow(/confirm_name/);
  });

  it('refuses a broadcast tool without confirmation', () => {
    expect(() =>
      defineTool({
        ...base,
        name: 'bad_broadcast',
        category: 'broadcast',
        inputSchema: {},
      })
    ).toThrow(/confirm/);
    expect(() =>
      defineTool({
        ...base,
        name: 'bad_broadcast2',
        category: 'broadcast',
        confirmation: 'none',
        inputSchema: {},
      })
    ).toThrow(/require confirmation/);
  });

  it('refuses a go-live tool whose schema lacks confirm', () => {
    expect(() =>
      defineTool({
        ...base,
        name: 'bad_activate',
        category: 'config',
        confirmation: 'confirm',
        inputSchema: {},
      })
    ).toThrow(/confirm/);
  });

  it('refuses a required confirm or expected_name (the summary must be reachable)', () => {
    expect(() =>
      defineTool({
        ...base,
        name: 'bad_required_confirm',
        category: 'broadcast',
        inputSchema: { confirm: z.boolean() },
      })
    ).toThrow(/optional `confirm`/);
    expect(() =>
      defineTool({
        ...base,
        name: 'bad_required_name',
        category: 'delete',
        inputSchema: { confirm: confirmField, expected_name: z.string() },
      })
    ).toThrow(/optional `expected_name`/);
  });

  it('refuses confirmation on a read tool', () => {
    expect(() =>
      defineTool({
        ...base,
        name: 'bad_read',
        category: 'read',
        confirmation: 'confirm',
        inputSchema: { confirm: confirmField },
      })
    ).toThrow(/read tools/);
  });
});
