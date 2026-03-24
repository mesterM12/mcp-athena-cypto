Managing State
Managing State in Athena Apps

This guide explains how to manage state for custom UI components rendered inside Athena when building an app using the Agent SDK and an MCP server. You’ll learn how to decide where each piece of state belongs and how to persist it across renders and conversations.
Overview

State in an Athena app falls into three categories:
State type 	Owned by 	Lifetime 	Examples
Business data (authoritative) 	MCP server or backend service 	Long-lived 	Tasks, tickets, documents
UI state (ephemeral) 	The widget instance inside Athena 	Only for the active widget 	Selected row, expanded panel, sort order
Cross-session state (durable) 	Your backend or storage 	Cross-session/conversation 	Saved filters, view mode, workspace selection

Place every piece of state where it belongs so the UI stays consistent and the chat matches the expected intent.
How UI Components Live Inside Athena

When your app returns a custom UI component, Athena renders that component inside a widget that is tied to a specific message in the conversation. The widget persists as long as that message exists in the thread.

Key behavior:

    Widgets are message-scoped: Every response that returns a widget creates a fresh instance with its own UI state.
    UI state sticks with the widget: When you reopen or refresh the same message, the widget restores its saved state.
    Server data drives the truth: The widget only sees updated business data when a tool call completes.

1. Business State (Authoritative)

Business data is the source of truth. It should live on your MCP server or backend, not inside the widget.

When the user takes an action:

    The UI calls a server tool.
    The server updates data.
    The server returns the new authoritative snapshot.
    The widget re-renders using that snapshot.

2. UI State (Ephemeral)

UI state describes how data is being viewed, not the data itself. Store UI state inside the widget instance using:

    window.openai.widgetState – read the current widget-scoped state snapshot.
    window.openai.setWidgetState(newState) – write the next snapshot.

React apps should use the provided useWidgetState hook instead of reading globals directly.
Image IDs in widget state

If your widget works with images, use the structured widget state shape and include an imageIds array. The host will expose these file IDs to the model on follow-up turns.
3. Cross-session state

Preferences that must persist across conversations, devices, or sessions should be stored in your backend.

Apps SDK handles conversation state automatically, but most real-world apps also need durable storage. You might cache fetched data, keep track of user preferences, or persist artifacts created inside a component.
Bring your own backend

If you already run an API or need multi-user collaboration, integrate with your existing storage layer. In this model:

    Authenticate the user via OAuth so you can map Athena identities to your internal accounts.
    Use your backend’s APIs to fetch and mutate data.
    Return sufficient structured content so the model can understand the data even if the component fails to load.

Summary

    Store business data on the server.
    Store UI state inside the widget using window.openai.widgetState.
    Store cross-session state in backend storage you control.
    Avoid using localStorage for core state.
