export type RuleScope =
  | { type: "all" }
  | { type: "feeds" | "folders"; ids: string[] };
export type RuleCondition =
  | {
      field: "title" | "body";
      operator: "contains" | "not-contains";
      match: "any" | "all" | "phrase";
      value: string;
    }
  | {
      field: "wordCount";
      operator: "less" | "greater" | "between";
      value: number;
      upper?: number;
    }
  | {
      field: "author";
      operator: "is" | "is-not" | "contains" | "missing";
      value: string;
    }
  | {
      field: "url";
      operator: "domain-is" | "domain-is-not" | "contains" | "not-contains";
      value: string;
    }
  | { field: "images" | "thumbnail"; operator: "has" | "has-none" };
export interface RuleDefinition {
  version: 1;
  scope: RuleScope;
  mode: "all" | "any";
  conditions: RuleCondition[];
}
export interface RuleInput {
  name: string;
  enabled: boolean;
  definition: RuleDefinition;
}
export interface RuleDto extends RuleInput {
  id: string;
  unavailableTargets: string[];
}
