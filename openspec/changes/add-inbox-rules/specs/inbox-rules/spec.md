# Inbox Rules

## Purpose

Let readers maintain a personal Inbox by excluding feed articles with reversible, user-owned rules while retaining complete source streams.

## ADDED Requirements

### Requirement: Opt-out Inbox
Inbox SHALL contain the user's subscribed feed articles except those matching at least one enabled exclusion rule. All, Unread, Today, individual feeds, folders, Saved, Read Later, and Google Reader views SHALL retain their existing membership semantics. Rule evaluation SHALL NOT delete articles or mutate read, star, or read-later state.

#### Scenario: Unconfigured feed
- **WHEN** an article belongs to a feed with no applicable enabled rules
- **THEN** it is included in Inbox subject to the selected read filter

#### Scenario: Excluded article remains accessible
- **WHEN** an unread article matches an enabled exclusion rule
- **THEN** Inbox omits it while All, Unread, and native-client views continue to include it as unread

### Requirement: Owned rule management
Authenticated users SHALL create, list, edit, enable, disable, and delete their own named rules. Foreign rule IDs SHALL return not found. Invalid definitions SHALL fail without saving. Each rule SHALL have one scope, all/any condition matching, at least one condition, and the sole action Exclude from Inbox.

#### Scenario: Account isolation
- **WHEN** another account requests or mutates a rule it does not own
- **THEN** the rule is not disclosed or changed and not found is returned

#### Scenario: Invalid draft
- **WHEN** a rule has no name, empty conditions, empty selected scope, invalid operator, empty text operand, or invalid numeric range
- **THEN** saving fails with validation feedback and the prior rule remains unchanged

### Requirement: Scope and condition composition
A rule SHALL apply to all subscribed feeds, selected subscribed feeds, or selected owned folders. Scope SHALL be required before evaluating all/any conditions. Folder scope SHALL follow current subscription membership. Any matching enabled rule SHALL exclude the article without rule ordering or include overrides. Missing selected targets SHALL NOT broaden scope.

#### Scenario: All versus any
- **WHEN** an in-scope article satisfies one of two conditions
- **THEN** it matches an any rule and does not match an all rule

#### Scenario: Folder membership changes
- **WHEN** a subscription moves into or out of a selected folder
- **THEN** existing and future articles follow its current folder scope on the next Inbox query

#### Scenario: Deleted target
- **WHEN** a selected feed or folder no longer exists
- **THEN** it matches no articles and the rule is shown with an unavailable-target indication

### Requirement: Original feed text matching
Title and feed body SHALL support contains/does-not-contain any supplied words, all supplied words, or an exact phrase, ignoring capitalization. Body text SHALL be readable original feed content with HTML entities decoded, block boundaries separated, whitespace collapsed, and non-content markup ignored. Full-content extraction SHALL NOT affect any rule condition.

#### Scenario: Normalized body
- **WHEN** a phrase spans adjacent paragraphs or includes an encoded ampersand
- **THEN** matching uses separated readable text rather than HTML source

#### Scenario: Words and phrases
- **WHEN** the word operand is “cat” and the title contains only “catalog”
- **THEN** the word condition does not match
- **AND** an exact phrase condition matches contiguous normalized text, ignoring capitalization

#### Scenario: Fetched content
- **WHEN** opening an article obtains a longer body with different words or images
- **THEN** its rule matches remain based on the original feed content and stored thumbnail

### Requirement: Feed word count
Rules SHALL support feed word count less than, greater than, or between nonnegative integer bounds. Less/greater comparisons SHALL be strict and between SHALL include both endpoints. Count SHALL use readable original body words with a consistent Unicode-aware segmentation policy shared by preview and Inbox.

#### Scenario: Boundary and empty body
- **WHEN** a body has exactly 200 words
- **THEN** less than 200 does not match and between 200 and 300 matches
- **AND** an empty body counts as zero words

### Requirement: Author and URL conditions
Author SHALL support is, is not, contains, and is missing, ignoring capitalization and surrounding whitespace. Article URL SHALL support domain is/is not and URL contains/does not contain. Domain comparison SHALL use the parsed hostname without scheme, port, or path and require an exact hostname. Missing or malformed URLs SHALL NOT match URL conditions.

#### Scenario: Missing author
- **WHEN** the author is blank or whitespace
- **THEN** is missing matches and the author is compared as empty text for other operators

#### Scenario: Exact domain
- **WHEN** the domain operand is example.com
- **THEN** https://example.com/post matches and https://sub.example.com/post does not

### Requirement: Separate image predicates
Rules SHALL distinguish feed body has images/has no images from has thumbnail/has no thumbnail. Feed-body images SHALL mean at least one image element with a usable HTTP(S) source in original feed content; feed icons and enclosure-only images SHALL NOT count. Thumbnail presence SHALL mean an existing stored article-splash association. Image loading failures in the browser SHALL NOT change matching.

#### Scenario: Inline image without thumbnail
- **WHEN** original feed content has an image but no stored splash exists
- **THEN** has images and has no thumbnail match

#### Scenario: Enclosure thumbnail
- **WHEN** an enclosure supplied a stored splash but the feed body contains no image
- **THEN** has no images and has thumbnail match

### Requirement: Retroactive and consistent evaluation
Successful rule saves, toggles, and deletion SHALL affect existing and future entries on the next Inbox query. Preview SHALL evaluate an unsaved draft against all currently stored owned feed articles and return the total matching count plus a bounded sample. Preview SHALL use the same semantics as Inbox, ignore other rules, and make no persistent changes.

#### Scenario: Disable rule
- **WHEN** the only matching enabled rule is disabled
- **THEN** the article returns to Inbox without changing read status

#### Scenario: Draft preview
- **WHEN** an edited draft matches twelve articles including previously read articles
- **THEN** preview reports twelve with a sample and leaves saved rules and article state unchanged

### Requirement: Complete pagination and scoped reading actions
Inbox SHALL support existing List/Cards presentation, read filtering, sorting, pagination, deep links, and reader return behavior. Excluded entries SHALL NOT consume visible page slots or cause false exhaustion. Inbox mark-all-read SHALL affect only included articles within its requested bounds. Its unread badge SHALL count included unread articles; existing unread badges SHALL retain their totals.

#### Scenario: Excluded page candidates
- **WHEN** many excluded articles precede an included article in sort order
- **THEN** pagination continues to the included article or true exhaustion without reporting an empty final result prematurely

#### Scenario: Mark Inbox read
- **WHEN** the user marks Inbox read
- **THEN** included articles within the requested bounds become read and excluded unread articles remain unread

### Requirement: Rule discovery and editing interface
The sidebar SHALL expose a Rules management section and an Inbox stream link when at least one rule exists, including disabled rules. Rules SHALL offer an empty-state creation path. Feed-entry actions SHALL offer “Filter articles like this…” opening an unsaved draft scoped to that feed with editable suggested conditions. Editors SHALL provide preview before save and preserve drafts on failures.

#### Scenario: Start from an article
- **WHEN** the user invokes Filter articles like this on an owned feed entry
- **THEN** an editable draft opens with its feed selected and no rule is saved until Save is used

#### Scenario: No enabled rules
- **WHEN** all existing rules are disabled or a user directly opens Inbox with no rules
- **THEN** Inbox includes all feed articles subject to its read filter

#### Scenario: Save failure
- **WHEN** saving a rule fails
- **THEN** the editor retains entered values and displays actionable feedback
