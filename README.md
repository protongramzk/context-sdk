# ContextSDK

A lightweight, production-ready conversation management library for browser environments. ContextSDK provides comprehensive support for message metadata, conversation versioning, and extensible plugin architecture through a hook-based system.

## Overview

ContextSDK is a browser-based library built on IndexedDB that enables full-featured conversation management without external dependencies. The library implements a plugin architecture with hooks at critical lifecycle points, enabling developers to extend functionality according to specific requirements.

## Table of Contents

- [Installation](#installation)
- [Quick Start](#quick-start)
- [Core Features](#core-features)
- [API Reference](#api-reference)
- [Usage Examples](#usage-examples)
- [Plugin Development](#plugin-development)
- [Hook System](#hook-system)
- [Browser Support](#browser-support)
- [Performance](#performance)
- [Architecture](#architecture)

## Installation

### Via CDN

```html
<script src="https://cdn.jsdelivr.net/npm/contextsdk@1.1.0/ContextSDK.js"></script>
```

### Manual Installation

Copy `context-sdk.js` to your project directory and import as needed.

## Quick Start

### Basic Initialization

```javascript

const sdk = new ContextSDK({
  dbName: 'my-app-context',
  dbVersion: 2
})
```

### Save a Message

```javascript
const conversationId = 'conv_001'

await sdk.save(conversationId, {
  role: 'user',
  content: 'What is machine learning?'
}, {
  sentiment: 'curious',
  category: 'technical-question',
  tags: ['ml', 'learning', 'question'],
  confidence: 0.95
})
```

### Load Messages

```javascript
const messages = await sdk.load(conversationId)
console.log(messages)
```

### List All Conversations

```javascript
const conversations = await sdk.list()
conversations.forEach(conv => {
  console.log(conv.title, '-', conv.count, 'messages')
})
```

## Core Features

### Message Metadata and Tagging

Every message can include rich metadata for organization, analysis, and categorization.

#### Message Structure

```javascript
{
  id: 'msg_conv_001_0_1234567890',
  conversationId: 'conv_001',
  role: 'user',
  content: 'Message text',
  timestamp: '2026-03-08T12:00:00Z',
  version: 0,
  metadata: {
    sentiment: 'positive',
    category: 'greeting',
    tags: ['welcome', 'polite'],
    confidence: 0.95,
    edited: false,
    edited_at: null
  }
}
```

#### Adding Metadata

```javascript
await sdk.save(conversationId, {
  role: 'assistant',
  content: 'Machine learning is a subset of AI.'
}, {
  sentiment: 'informative',
  category: 'explanation',
  tags: ['ml', 'ai', 'education'],
  confidence: 0.98
})
```

#### Managing Conversation Tags

```javascript
// Add tags to conversation
await sdk.addTags(conversationId, ['important', 'client-a'])

// Remove tags
await sdk.removeTags(conversationId, ['client-a'])

// View tags in list
const conversations = await sdk.list()
const tagged = conversations.filter(c => 
  c.tags.includes('important')
)
```

### Conversation Versioning and History

Track all changes to conversations and restore to previous states.

#### Creating Snapshots

```javascript
// Create checkpoint before modifications
const snapshot = await sdk.createSnapshot(
  conversationId,
  'Before user feedback'
)

console.log(snapshot)
// {
//   id: 'snapshot_conv_001_1234567890',
//   conversationId: 'conv_001',
//   timestamp: '2026-03-08T12:00:00Z',
//   label: 'Before user feedback',
//   data: { ... full conversation data ... }
// }
```

#### Retrieving Snapshots

```javascript
const snapshots = await sdk.getSnapshots(conversationId)

snapshots.forEach(snapshot => {
  console.log(snapshot.label, snapshot.timestamp)
})
```

#### Restoring from Snapshot

```javascript
await sdk.restoreSnapshot(snapshotId)
```

#### Soft Delete (Recoverable)

```javascript
// Mark as deleted but keep data
await sdk.deleteConversation(conversationId)

// List deleted conversations
const deleted = await sdk.listDeleted()

// Restore deleted conversation
await sdk.restoreConversation(conversationId)
```

#### Hard Delete (Permanent)

```javascript
// Permanently remove conversation
await sdk.hardDeleteConversation(conversationId)
```

#### Message Edit History

```javascript
// Edit a message
await sdk.editMessage(conversationId, messageId, 
  'Updated content', 
  { sentiment: 'neutral' }
)

// View edit history
const history = await sdk.getMessageHistory(conversationId, messageId)
history.forEach(version => {
  console.log(version.timestamp, version.operation)
})
```

### Plugin and Hook System

Extend functionality through plugins and lifecycle hooks.

#### Available Hook Points

Lifecycle hooks:
- `beforeSave` - Before message save
- `afterSave` - After message save  
- `beforeLoad` - Before loading messages
- `afterLoad` - After loading messages
- `beforeDelete` - Before conversation delete
- `afterDelete` - After conversation delete

Operation hooks:
- `beforeSearch` - Before search operation
- `afterSearch` - After search operation
- `beforeExport` - Before export operation
- `afterExport` - After export operation

Error hooks:
- `onError` - Any error occurrence
- `onValidationError` - Validation errors

#### Registering Hooks

```javascript
const unsubscribe = sdk.on('afterSave', async (data) => {
  console.log('Message saved:', data.message.id)
  return data
})

// Unsubscribe
unsubscribe()
```

#### Creating Plugins

```javascript
class AnalyticsPlugin {
  name = 'analytics'
  
  install(sdk) {
    sdk.on('afterSave', (data) => {
      this.trackEvent('message_saved', {
        length: data.message.content.length,
        sentiment: data.message.metadata.sentiment,
        tags: data.message.metadata.tags.length
      })
    })

    sdk.on('afterDelete', (data) => {
      this.trackEvent('conversation_deleted', {
        conversationId: data.id
      })
    })
  }

  trackEvent(name, properties) {
    console.log('Event:', name, properties)
    // Send to analytics service
  }
}

sdk.use(new AnalyticsPlugin())
```

#### Validation Plugin Example

```javascript
class ValidationPlugin {
  name = 'validation'
  
  install(sdk) {
    sdk.on('beforeSave', async (data) => {
      if (data.chat.content.length > 5000) {
        throw new Error('Message exceeds maximum length')
      }
      if (!data.chat.content.trim()) {
        throw new Error('Message cannot be empty')
      }
      return data
    })
  }
}

sdk.use(new ValidationPlugin())
```

## API Reference

### Constructor

```javascript
new ContextSDK(options)
```

Options:
- `dbName` (string): IndexedDB database name. Default: "contextsdk-db"
- `dbVersion` (number): Database schema version. Default: 2

### Message Methods

#### save()

```javascript
await sdk.save(id, chat, metadata)
```

Parameters:
- `id` (string): Conversation identifier
- `chat` (object): Message object with `role` and `content`
- `metadata` (object, optional): Metadata with sentiment, category, tags

Returns: Promise resolving to enhanced message object

#### load()

```javascript
await sdk.load(id, limit)
```

Parameters:
- `id` (string): Conversation identifier
- `limit` (number, optional): Number of messages to load

Returns: Promise resolving to array of messages

#### editMessage()

```javascript
await sdk.editMessage(conversationId, messageId, newContent, metadata)
```

Parameters:
- `conversationId` (string): Conversation identifier
- `messageId` (string): Message identifier to edit
- `newContent` (string): Updated message content
- `metadata` (object, optional): Updated metadata

Returns: Promise resolving to updated message

#### getMessageHistory()

```javascript
await sdk.getMessageHistory(conversationId, messageId)
```

Returns: Promise resolving to array of message versions

### Conversation Methods

#### list()

```javascript
await sdk.list()
```

Returns: Promise resolving to array of conversation summaries

#### getMeta()

```javascript
await sdk.getMeta(id)
```

Returns: Promise resolving to conversation metadata

#### renameConversation()

```javascript
await sdk.renameConversation(id, title)
```

Returns: Promise resolving when complete

#### deleteConversation()

```javascript
await sdk.deleteConversation(id)
```

Soft delete. Returns: Promise resolving when complete

#### restoreConversation()

```javascript
await sdk.restoreConversation(id)
```

Restore soft-deleted conversation. Returns: Promise resolving to conversation

#### hardDeleteConversation()

```javascript
await sdk.hardDeleteConversation(id)
```

Permanent deletion. Returns: Promise resolving when complete

#### listDeleted()

```javascript
await sdk.listDeleted()
```

Returns: Promise resolving to array of deleted conversations

### Tagging Methods

#### addTags()

```javascript
await sdk.addTags(id, tags)
```

Parameters:
- `id` (string): Conversation identifier
- `tags` (array): Array of tag strings

Returns: Promise resolving to updated tags array

#### removeTags()

```javascript
await sdk.removeTags(id, tags)
```

Returns: Promise resolving to updated tags array

### Versioning Methods

#### createSnapshot()

```javascript
await sdk.createSnapshot(id, label)
```

Parameters:
- `id` (string): Conversation identifier
- `label` (string, optional): Descriptive label for snapshot

Returns: Promise resolving to snapshot object

#### getSnapshots()

```javascript
await sdk.getSnapshots(id)
```

Returns: Promise resolving to array of snapshots

#### restoreSnapshot()

```javascript
await sdk.restoreSnapshot(snapshotId)
```

Returns: Promise resolving to restored conversation

### Search and Export Methods

#### search()

```javascript
await sdk.search(keyword)
```

Parameters:
- `keyword` (string): Search term

Returns: Promise resolving to search results array

#### export()

```javascript
await sdk.export(format)
```

Parameters:
- `format` (string): Export format - 'json', 'csv', or 'markdown'

Returns: Promise resolving to Blob object

#### import()

```javascript
await sdk.import(data)
```

Parameters:
- `data` (array): Array of conversation objects

Returns: Promise resolving when complete

#### clear()

```javascript
await sdk.clear()
```

Deletes all conversations. Returns: Promise resolving when complete

### Plugin Methods

#### use()

```javascript
sdk.use(plugin)
```

Parameters:
- `plugin` (object): Plugin with `name` property and `install` method

Returns: SDK instance for chaining

#### on()

```javascript
sdk.on(hookPoint, handler)
```

Parameters:
- `hookPoint` (string): Hook name
- `handler` (function): Async handler function

Returns: Unsubscribe function

#### triggerHook()

```javascript
await sdk.triggerHook(hookPoint, data)
```

Parameters:
- `hookPoint` (string): Hook name
- `data` (object): Data to pass to handlers

Returns: Promise resolving to processed data

### Observer Pattern Methods

#### subscribe()

```javascript
sdk.subscribe(callback)
```

Parameters:
- `callback` (function): Callback receiving (event, data)

Returns: Unsubscribe function

#### notify()

```javascript
sdk.notify(event, data)
```

Emits event to all subscribers.

## Usage Examples

### Complete Chat Application

```javascript
class ChatApp {
  constructor() {
    this.sdk = new ContextSDK()
    this.currentConversationId = null
    this.setupHooks()
  }

  setupHooks() {
    this.sdk.on('beforeSave', async (data) => {
      console.log('Validating message...')
      return data
    })

    this.sdk.on('afterSave', async (data) => {
      this.renderMessage(data.message)
    })
  }

  async newConversation() {
    this.currentConversationId = 'conv_' + Date.now()
    this.render()
  }

  async sendMessage(content) {
    if (!this.currentConversationId) {
      await this.newConversation()
    }

    const message = await this.sdk.save(this.currentConversationId, {
      role: 'user',
      content
    }, {
      sentiment: 'neutral',
      category: 'general'
    })

    return message
  }

  async loadConversation(id) {
    this.currentConversationId = id
    const messages = await this.sdk.load(id)
    this.renderMessages(messages)
  }

  renderMessage(message) {
    console.log(message.role + ':', message.content)
  }

  renderMessages(messages) {
    messages.forEach(msg => this.renderMessage(msg))
  }

  render() {
    console.log('Rendering application...')
  }
}

const app = new ChatApp()
```

### Advanced Plugin System

```javascript
class LoggingPlugin {
  name = 'logging'
  
  install(sdk) {
    sdk.on('beforeSave', (data) => {
      console.log('Save starting:', data.id)
      return data
    })

    sdk.on('afterSave', (data) => {
      console.log('Save complete:', data.id)
      return data
    })

    sdk.on('onError', (error) => {
      console.error('SDK Error:', error)
      return error
    })
  }
}

class StorageMonitorPlugin {
  name = 'storage-monitor'
  
  install(sdk) {
    sdk.on('afterSave', async (data) => {
      const conversations = await sdk.list()
      const totalMessages = conversations.reduce((sum, c) => sum + c.count, 0)
      console.log('Total messages:', totalMessages)
      return data
    })
  }
}

const sdk = new ContextSDK()
sdk.use(new LoggingPlugin())
sdk.use(new StorageMonitorPlugin())
```

### Data Export and Backup

```javascript
async function backupConversations() {
  const blob = await sdk.export('json')
  const url = URL.createObjectURL(blob)
  
  const link = document.createElement('a')
  link.href = url
  link.download = 'conversations_' + Date.now() + '.json'
  link.click()
  
  URL.revokeObjectURL(url)
}

async function restoreBackup(file) {
  const text = await file.text()
  const data = JSON.parse(text)
  
  await sdk.import(data)
  console.log('Backup restored:', data.length, 'conversations')
}
```

### Conversation Search and Filtering

```javascript
async function searchConversations(keyword) {
  const results = await sdk.search(keyword)
  
  results.forEach(result => {
    console.log('Conversation:', result.id)
    console.log('Matches:', result.matchCount)
  })
  
  return results
}

async function findImportantConversations() {
  const conversations = await sdk.list()
  const important = conversations.filter(c => 
    c.tags.includes('important')
  )
  
  return important
}
```

## Plugin Development

### Plugin Structure

All plugins must implement the following interface:

```javascript
class CustomPlugin {
  name = 'plugin-name'
  
  install(sdk) {
    // Register hooks and setup
    sdk.on('hookPoint', async (data) => {
      // Process data
      return data
    })
  }
}
```

### Plugin Best Practices

1. Use unique plugin names to avoid conflicts
2. Always return data from hook handlers for chaining
3. Handle errors gracefully within hook handlers
4. Clean up resources in appropriate hooks
5. Document hook dependencies

## Hook System

### Hook Execution Order

Hooks at the same point execute in registration order. Handlers run sequentially, with each receiving the output of the previous handler.

### Error Handling in Hooks

```javascript
sdk.on('beforeSave', async (data) => {
  try {
    // Validate
    if (!data.chat.content) {
      throw new Error('Empty content')
    }
    return data
  } catch (error) {
    // Errors are caught and passed to onError hook
    throw error
  }
})

sdk.on('onError', async (error) => {
  console.error('Operation failed:', error)
  return error
})
```

## Browser Support

| Browser | Version | Support |
|---------|---------|---------|
| Chrome | 24+ | Full |
| Firefox | 13+ | Full |
| Safari | 11+ | Full |
| Edge | 79+ | Full |
| Internet Explorer | 11 | Not supported |

Support requires IndexedDB and ES6 Promise/async-await capabilities.

## Performance

Benchmark results on typical hardware:

| Operation | Time |
|-----------|------|
| Save message | Less than 10ms |
| Load 100 messages | Less than 50ms |
| List 100 conversations | Less than 30ms |
| Search 1000 messages | Less than 100ms |
| Export full database | Less than 200ms |

Storage capacity depends on browser quota, typically 50MB+ per domain.

## Architecture

### Database Schema

ContextSDK uses three IndexedDB object stores:

1. **conversations** - Main store for conversation data
   - Indexes: updated, created, tags
   - Stores complete conversation with all messages

2. **messageHistory** - Version tracking for messages
   - Indexes: conversationId, timestamp, version
   - Stores all message modifications

3. **snapshots** - Point-in-time backups
   - Indexes: conversationId, timestamp
   - Stores conversation snapshots

### Data Flow

```
Input -> Validation -> beforeHook -> Operation -> afterHook -> Events
```

### Module Dependencies

Zero external dependencies. Uses only browser native APIs:
- IndexedDB for persistence
- Promise/async-await for asynchronous operations
- ES6 Map and Set for collections
- JSON for serialization

## Configuration

### Custom Database Settings

```javascript
const sdk = new ContextSDK({
  dbName: 'my-custom-db',
  dbVersion: 2
})
```

Database versions allow schema migrations. Increment when changing structure.

## Security Considerations

1. All data stored locally in browser
2. No data transmission to external servers
3. No built-in encryption (implement via hooks if needed)
4. IndexedDB supports origin isolation
5. Consider implementing encryption through plugins

## Limitations

1. Storage limited by browser quota (typically 50MB+)
2. Not suitable for real-time multi-device sync without backend
3. Mobile browsers may clear storage under memory pressure
4. No built-in server synchronization

## Migration Guide

### From Version 1.0 to 1.1

No breaking changes. Version 1.1 is fully backward compatible with 1.0.

To use new features:

```javascript
// Message metadata (new in 1.1)
await sdk.save(convId, message, {
  sentiment: 'positive',
  tags: ['important']
})

// Snapshots (new in 1.1)
await sdk.createSnapshot(convId, 'Checkpoint')

// Hooks (new in 1.1)
sdk.on('afterSave', (data) => {
  console.log('Saved')
})
```

## License

MIT License - Free to use in any project, commercial or otherwise.

## Contributing

Report issues or suggest improvements through standard channels.

## Version History

### 1.1.0 (Current)

- Message metadata and tagging system
- Conversation versioning with snapshots
- Plugin/hook system (11 hook points)
- Soft delete with restore capability
- Enhanced exports (JSON, CSV, Markdown)
- Message edit history tracking
- Conversation tags management

### 1.0.0

- Initial release
- Basic CRUD operations
- Observer pattern
- JSON export/import

## Support

For comprehensive information:
- Review this documentation
- Check code examples in playground.html
- Examine ContextSDK.js source code
- Refer to CHANGELOG.md for version details
