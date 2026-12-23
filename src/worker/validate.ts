export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateSetupBody(raw: unknown): ValidationResult<{ password: string }> {
  if (!isPlainObject(raw) || typeof raw.password !== "string") {
    return { ok: false, error: "参数无效" };
  }
  if (raw.password.length < 6) {
    return { ok: false, error: "访问口令长度至少为 6 位" };
  }
  if (raw.password.length > 128) {
    return { ok: false, error: "访问口令过长" };
  }
  return { ok: true, data: { password: raw.password } };
}

export function validateLoginBody(raw: unknown): ValidationResult<{ password: string }> {
  if (!isPlainObject(raw) || typeof raw.password !== "string") {
    return { ok: false, error: "参数无效" };
  }
  if (raw.password.length < 1) {
    return { ok: false, error: "请输入访问口令" };
  }
  if (raw.password.length > 128) {
    return { ok: false, error: "参数无效" };
  }
  return { ok: true, data: { password: raw.password } };
}

function parseNullablePositiveInt(
  value: unknown
): { ok: true; value: number | null } | { ok: false } {
  if (value === null) return { ok: true, value: null };
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    return { ok: true, value };
  }
  return { ok: false };
}

export function validateAddSubscriptionBody(
  raw: unknown
): ValidationResult<{ input: string; groupId?: number | null }> {
  if (!isPlainObject(raw) || typeof raw.input !== "string") {
    return { ok: false, error: "参数无效" };
  }
  const input = raw.input.trim();
  if (input.length < 1) {
    return { ok: false, error: "请输入微博 UID 或主页链接" };
  }
  if (input.length > 300) {
    return { ok: false, error: "参数无效" };
  }
  if (raw.groupId !== undefined) {
    const parsedGroup = parseNullablePositiveInt(raw.groupId);
    if (!parsedGroup.ok) {
      return { ok: false, error: "分组参数无效" };
    }
    return { ok: true, data: { input, groupId: parsedGroup.value } };
  }
  return { ok: true, data: { input } };
}

export function validateUpdateSubscriptionBody(
  raw: unknown
): ValidationResult<{ groupId: number | null }> {
  if (!isPlainObject(raw) || raw.groupId === undefined) {
    return { ok: false, error: "参数无效" };
  }
  const parsedGroup = parseNullablePositiveInt(raw.groupId);
  if (!parsedGroup.ok) {
    return { ok: false, error: "分组参数无效" };
  }
  return { ok: true, data: { groupId: parsedGroup.value } };
}

export function validateCreateGroupBody(
  raw: unknown
): ValidationResult<{ name: string }> {
  if (!isPlainObject(raw) || typeof raw.name !== "string") {
    return { ok: false, error: "请输入分组名称" };
  }
  const name = raw.name.trim();
  if (name.length < 1) {
    return { ok: false, error: "请输入分组名称" };
  }
  if (name.length > 30) {
    return { ok: false, error: "分组名称不能超过 30 个字符" };
  }
  return { ok: true, data: { name } };
}

export function validateUpdateGroupBody(
  raw: unknown
): ValidationResult<{ name?: string; sortOrder?: number }> {
  if (!isPlainObject(raw)) {
    return { ok: false, error: "参数无效" };
  }
  const data: { name?: string; sortOrder?: number } = {};
  if (raw.name !== undefined) {
    if (typeof raw.name !== "string") {
      return { ok: false, error: "分组名称无效" };
    }
    const name = raw.name.trim();
    if (name.length < 1) {
      return { ok: false, error: "请输入分组名称" };
    }
    if (name.length > 30) {
      return { ok: false, error: "分组名称不能超过 30 个字符" };
    }
    data.name = name;
  }
  if (raw.sortOrder !== undefined) {
    if (typeof raw.sortOrder !== "number" || !Number.isSafeInteger(raw.sortOrder)) {
      return { ok: false, error: "排序参数无效" };
    }
    data.sortOrder = raw.sortOrder;
  }
  if (data.name === undefined && data.sortOrder === undefined) {
    return { ok: false, error: "缺少更新字段" };
  }
  return { ok: true, data };
}

export function validateReadStateBody(raw: unknown): ValidationResult<{ isRead: boolean }> {
  if (!isPlainObject(raw) || typeof raw.isRead !== "boolean") {
    return { ok: false, error: "参数无效" };
  }
  return { ok: true, data: { isRead: raw.isRead } };
}

export function validateStarStateBody(raw: unknown): ValidationResult<{ isStarred: boolean }> {
  if (!isPlainObject(raw) || typeof raw.isStarred !== "boolean") {
    return { ok: false, error: "参数无效" };
  }
  return { ok: true, data: { isStarred: raw.isStarred } };
}

export function validateMarkAllReadBody(raw: unknown): {
  uid?: string;
  groupId?: number | "ungrouped";
  starredOnly?: boolean;
} {
  if (!isPlainObject(raw)) {
    return {};
  }
  const out: {
    uid?: string;
    groupId?: number | "ungrouped";
    starredOnly?: boolean;
  } = {};

  if (typeof raw.uid === "string") {
    const uid = raw.uid.trim();
    if (uid) out.uid = uid;
  }
  if (raw.groupId === "ungrouped") {
    out.groupId = "ungrouped";
  } else if (
    typeof raw.groupId === "number" &&
    Number.isSafeInteger(raw.groupId) &&
    raw.groupId > 0
  ) {
    out.groupId = raw.groupId;
  }
  if (typeof raw.starredOnly === "boolean" && raw.starredOnly) {
    out.starredOnly = true;
  }
  return out;
}

export interface UpdateSettingsData {
  weiboCookie?: string | null;
  clearVisitorCache?: boolean;
  currentPassword?: string;
  newPassword?: string;
  retentionDays?: number;
}

export function validateUpdateSettingsBody(
  raw: unknown
): ValidationResult<UpdateSettingsData> {
  if (!isPlainObject(raw)) {
    return { ok: false, error: "参数无效" };
  }
  const data: UpdateSettingsData = {};

  if (raw.weiboCookie !== undefined) {
    if (raw.weiboCookie === null) {
      data.weiboCookie = null;
    } else if (typeof raw.weiboCookie === "string") {
      if (raw.weiboCookie.length > 8000) {
        return { ok: false, error: "参数无效" };
      }
      data.weiboCookie = raw.weiboCookie;
    } else {
      return { ok: false, error: "参数无效" };
    }
  }

  if (raw.clearVisitorCache !== undefined) {
    if (typeof raw.clearVisitorCache !== "boolean") {
      return { ok: false, error: "参数无效" };
    }
    data.clearVisitorCache = raw.clearVisitorCache;
  }

  if (raw.currentPassword !== undefined) {
    if (typeof raw.currentPassword !== "string" || raw.currentPassword.length > 128) {
      return { ok: false, error: "参数无效" };
    }
    data.currentPassword = raw.currentPassword;
  }

  if (raw.newPassword !== undefined) {
    if (typeof raw.newPassword !== "string") {
      return { ok: false, error: "参数无效" };
    }
    if (raw.newPassword.length < 6) {
      return { ok: false, error: "新口令长度至少为 6 位" };
    }
    if (raw.newPassword.length > 128) {
      return { ok: false, error: "参数无效" };
    }
    data.newPassword = raw.newPassword;
  }

  if (raw.retentionDays !== undefined) {
    if (
      typeof raw.retentionDays !== "number" ||
      !Number.isSafeInteger(raw.retentionDays) ||
      (raw.retentionDays !== 0 && (raw.retentionDays < 7 || raw.retentionDays > 3650))
    ) {
      return { ok: false, error: "数据保留天数必须为 0（永久保留）或 7~3650 之间的整数" };
    }
    data.retentionDays = raw.retentionDays;
  }

  return { ok: true, data };
}

export function validateTestCookieBody(
  raw: unknown
): ValidationResult<{ cookie?: string }> {
  if (raw === null || raw === undefined) {
    return { ok: true, data: {} };
  }
  if (!isPlainObject(raw)) {
    return { ok: false, error: "参数无效" };
  }
  if (raw.cookie === undefined || raw.cookie === null) {
    return { ok: true, data: {} };
  }
  if (typeof raw.cookie !== "string" || raw.cookie.length > 8000) {
    return { ok: false, error: "Cookie 参数无效" };
  }
  const trimmed = raw.cookie.trim();
  return { ok: true, data: trimmed ? { cookie: trimmed } : {} };
}

export function validateCleanupBody(
  raw: unknown
): ValidationResult<{ retentionDays?: number }> {
  if (raw === null || raw === undefined) {
    return { ok: true, data: {} };
  }
  if (!isPlainObject(raw)) {
    return { ok: false, error: "参数无效" };
  }
  if (raw.retentionDays === undefined) {
    return { ok: true, data: {} };
  }
  if (
    typeof raw.retentionDays !== "number" ||
    !Number.isSafeInteger(raw.retentionDays) ||
    raw.retentionDays < 1 ||
    raw.retentionDays > 3650
  ) {
    return { ok: false, error: "清理天数必须是 1~3650 之间的整数" };
  }
  return { ok: true, data: { retentionDays: raw.retentionDays } };
}

export interface ImportSubscriptionsPayload {
  groups: Array<{ name: string; sortOrder?: number }>;
  subscriptions: Array<{
    weiboUid: string;
    screenName?: string;
    groupName?: string | null;
  }>;
}

export function validateImportSubscriptionsBody(
  raw: unknown
): ValidationResult<ImportSubscriptionsPayload> {
  if (!isPlainObject(raw)) {
    return { ok: false, error: "导入文件格式无效（需为 JSON 对象）" };
  }
  if (!Array.isArray(raw.subscriptions)) {
    return { ok: false, error: "导入文件缺少 subscriptions 数组" };
  }
  if (raw.subscriptions.length > 200) {
    return { ok: false, error: "单次最多导入 200 个订阅" };
  }

  const groups: Array<{ name: string; sortOrder?: number }> = [];
  if (Array.isArray(raw.groups)) {
    for (const item of raw.groups.slice(0, 100)) {
      if (!isPlainObject(item) || typeof item.name !== "string") continue;
      const name = item.name.trim();
      if (!name || name.length > 30) continue;
      const sortOrder =
        typeof item.sortOrder === "number" && Number.isSafeInteger(item.sortOrder)
          ? item.sortOrder
          : undefined;
      groups.push({ name, sortOrder });
    }
  }

  const subscriptions: ImportSubscriptionsPayload["subscriptions"] = [];
  for (const item of raw.subscriptions) {
    if (!isPlainObject(item)) continue;
    const uidRaw =
      typeof item.weiboUid === "string"
        ? item.weiboUid.trim()
        : typeof item.weiboUid === "number"
          ? String(item.weiboUid)
          : "";
    if (!/^\d{5,15}$/.test(uidRaw)) continue;
    const screenName =
      typeof item.screenName === "string" && item.screenName.trim()
        ? item.screenName.trim().slice(0, 60)
        : undefined;
    const groupName =
      typeof item.groupName === "string" && item.groupName.trim()
        ? item.groupName.trim().slice(0, 30)
        : null;
    subscriptions.push({ weiboUid: uidRaw, screenName, groupName });
  }

  if (subscriptions.length === 0 && groups.length === 0) {
    return { ok: false, error: "导入文件中没有有效的订阅或分组记录" };
  }

  return { ok: true, data: { groups, subscriptions } };
}

