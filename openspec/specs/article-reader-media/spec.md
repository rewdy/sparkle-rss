# Article Reader Media Specification

## Purpose

Keep inline video usable within the web reader's article column as the available width changes.

## Requirements

### Requirement: Inline video fits the article column

The web reader SHALL constrain each native video in the displayed article body to the available width. It SHALL retain the video's proportions, keep videos that already fit at their normal size, and preserve any existing native playback controls. A video SHALL cause neither the reading pane nor the page to scroll horizontally. This behavior SHALL apply to existing and newly stored Original, Fetched article, and saved URL bodies wherever the shared reader displays them.

#### Scenario: Wide video in stored feed content

- **WHEN** a reader opens an existing article whose Original body contains a native video with publisher-supplied dimensions wider than the article column
- **THEN** the video fits the available width and its height scales proportionally
- **AND** the video's existing controls stay visible and usable
- **AND** the video creates no horizontal scrolling in the reading pane or page

#### Scenario: Intrinsic dimensions arrive after rendering

- **WHEN** a video without explicit dimensions appears and later loads metadata giving it a wide intrinsic size
- **THEN** it stays within the article column before and after metadata loads and shows the video at its native proportions once known

#### Scenario: Switch content source or resize the reader

- **WHEN** a reader switches between Original and Fetched article, opens a saved URL article, or changes the viewport width
- **THEN** each displayed video fits the available column and a video that already fits keeps its normal size
