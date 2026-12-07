// The 版型 and 組成要素 of a template, as the 自評表, 簽核流程 and 自評範本管理 code names them. The requests of the
// old 題庫管理 pages that lived here went with those pages (Q165).

export type TemplateLayout = 'element' | 'control_activity'
/**
 * 組成要素 (處理準則第 6 條, #62). 控制活動類 is always control_activities; a 要素類 template is one
 * of the other four, or null (未分類) when nobody chose one and the database could not infer it from the 編號.
 */
export type TemplateComponent =
  | 'control_environment'
  | 'risk_assessment'
  | 'control_activities'
  | 'information_communication'
  | 'monitoring'
