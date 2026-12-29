import { type ClientSchema, a, defineData } from "@aws-amplify/backend";

const schema = a.schema({
  ChaosRun: a
    .model({
      slug: a.string().required(),
      target_url: a.string().required(),
      target_host: a.string().required(),
      page_title: a.string().required(),
      status: a.string().required(),
      is_featured: a.boolean().required(),
      is_public: a.boolean().required(),
      baseline_status_code: a.integer(),
      baseline_noise_pct: a.float().required(),
      noisy_baseline: a.boolean().required(),
      baseline_duration_ms: a.integer().required(),
      total_duration_ms: a.integer().required(),
      third_party_count: a.integer().required(),
      baseline_screenshot_b64: a.string(),
      baseline_meta: a.json(),
      created_at: a.string().required()
    })
    .secondaryIndexes((index) => [
      index("slug").queryField("listChaosRunsBySlug"),
      index("target_url").sortKeys(["created_at"]).queryField("listChaosRunsByTargetUrl")
    ])
    .authorization((allow) => [allow.publicApiKey()]),

  ChaosPlug: a
    .model({
      run_id: a.string().required(),
      plug_order: a.integer().required(),
      origin: a.string().required(),
      hostname: a.string().required(),
      verdict: a.string().required(),
      resource_types: a.string().array(),
      blocked_request_count: a.integer().required(),
      raw_visual_diff_pct: a.float().required(),
      net_visual_impact_pct: a.float().required(),
      text_loss_pct: a.float().required(),
      new_broken_images: a.integer().required(),
      probe_status: a.string().required(),
      probe_detail: a.string(),
      new_page_errors: a.json(),
      new_console_errors: a.json(),
      worker_duration_ms: a.integer().required(),
      screenshot_b64: a.string(),
      created_at: a.string().required()
    })
    .secondaryIndexes((index) => [
      index("run_id").sortKeys(["plug_order"]).queryField("listChaosPlugsByRunId")
    ])
    .authorization((allow) => [allow.publicApiKey()]),

  RateLimit: a
    .model({
      bucket_key: a.string().required(),
      hit_count: a.integer().required(),
      updated_at: a.string().required()
    })
    .identifier(["bucket_key"])
    .authorization((allow) => [allow.publicApiKey()])
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: "apiKey",
    apiKeyAuthorizationMode: {
      expiresInDays: 365
    }
  }
});
