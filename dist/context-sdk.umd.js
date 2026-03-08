(function (global, factory) {
  typeof exports === 'object' && typeof module !== 'undefined' ? factory(exports) :
  typeof define === 'function' && define.amd ? define(['exports'], factory) :
  (global = typeof globalThis !== 'undefined' ? globalThis : global || self, factory(global.ContextSDK = {}));
})(this, (function (exports) { 'use strict';

  /**
   * ContextSDK v1.1
   * Conversation management library with versioning, metadata, and plugin system
   * 
   * Features:
   * - Message metadata & tagging
   * - Conversation versioning & history
   * - Plugin/Hook system for extensibility
   */

  class ContextSDK {

    constructor(options = {}) {
      this.dbName = options.dbName || "contextsdk-db";
      this.dbVersion = options.dbVersion || 2;
      this.dbPromise = this.init();
      this.listeners = new Set();
      
      // Plugin/Hook system
      this.hooks = new Map();
      this.plugins = new Map();
      
      // Initialize default hooks
      this.initializeDefaultHooks();
    }

    /**
     * Initialize default hook points
     */
    initializeDefaultHooks() {
      const hookPoints = [
        'beforeSave', 'afterSave',
        'beforeLoad', 'afterLoad',
        'beforeDelete', 'afterDelete',
        'beforeSearch', 'afterSearch',
        'beforeExport', 'afterExport',
        'onError', 'onValidationError'
      ];
      
      hookPoints.forEach(point => {
        this.hooks.set(point, new Set());
      });
    }

    /**
     * Initialize IndexedDB with schema for v1.1
     */
    init() {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(this.dbName, this.dbVersion);

        req.onupgradeneeded = e => {
          const db = e.target.result;
          
          // Conversations store
          if (!db.objectStoreNames.contains("conversations")) {
            const store = db.createObjectStore("conversations", { keyPath: "id" });
            store.createIndex("updated", "updated");
            store.createIndex("created", "created");
            store.createIndex("tags", "tags", { multiEntry: true });
          }

          // Message history/versioning store
          if (!db.objectStoreNames.contains("messageHistory")) {
            const historyStore = db.createObjectStore("messageHistory", { keyPath: "id" });
            historyStore.createIndex("conversationId", "conversationId");
            historyStore.createIndex("timestamp", "timestamp");
            historyStore.createIndex("version", "version");
          }

          // Conversation snapshots for versioning
          if (!db.objectStoreNames.contains("snapshots")) {
            const snapshotStore = db.createObjectStore("snapshots", { keyPath: "id" });
            snapshotStore.createIndex("conversationId", "conversationId");
            snapshotStore.createIndex("timestamp", "timestamp");
          }
        };

        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      })
    }

    /**
     * Get object store with transaction mode
     */
    async store(storeName = "conversations", mode = "readonly") {
      const db = await this.dbPromise;
      const tx = db.transaction([storeName, "messageHistory", "snapshots"], mode);
      return tx.objectStore(storeName)
    }

    /**
     * Plugin System - Register a plugin
     */
    use(plugin) {
      if (!plugin.name || !plugin.install) {
        throw new Error("Invalid plugin: must have 'name' and 'install' method")
      }
      
      plugin.install(this);
      this.plugins.set(plugin.name, plugin);
      return this
    }

    /**
     * Hook System - Register a hook handler
     */
    on(hookPoint, handler) {
      if (!this.hooks.has(hookPoint)) {
        throw new Error(`Unknown hook point: ${hookPoint}`)
      }
      
      this.hooks.get(hookPoint).add(handler);
      
      // Return unsubscribe function
      return () => {
        this.hooks.get(hookPoint).delete(handler);
      }
    }

    /**
     * Execute all handlers for a hook point
     */
    async triggerHook(hookPoint, data) {
      if (!this.hooks.has(hookPoint)) return data
      
      let result = data;
      const handlers = Array.from(this.hooks.get(hookPoint));
      
      for (const handler of handlers) {
        try {
          result = await handler(result) || result;
        } catch (error) {
          await this.triggerHook('onError', { hookPoint, error, data });
        }
      }
      
      return result
    }

    /**
     * Subscribe to SDK events (legacy observer pattern)
     */
    subscribe(callback) {
      this.listeners.add(callback);
      return () => {
        this.listeners.delete(callback);
      }
    }

    /**
     * Notify all listeners
     */
    notify(event, data) {
      this.listeners.forEach(fn => {
        fn(event, data);
      });
    }

    /**
     * Validate message structure
     */
    validateMessage(message) {
      if (!message.role || !message.content) {
        throw new Error("Message must have 'role' and 'content'")
      }
      
      if (!['user', 'assistant'].includes(message.role)) {
        throw new Error("Message role must be 'user' or 'assistant'")
      }
      
      return true
    }

    /**
     * Save message with metadata and versioning
     */
    async save(id, chat, metadata = {}) {
      try {
        await this.triggerHook('beforeSave', { id, chat, metadata });
        this.validateMessage(chat);

        const store = await this.store("conversations", "readwrite");
        const req = store.get(id);

        return new Promise((resolve, reject) => {
          req.onsuccess = async () => {
            const now = new Date().toISOString();
            let convo = req.result;

            if (!convo) {
              convo = {
                id,
                title: "New Chat",
                version: "1.1",
                created: now,
                updated: now,
                messages: [],
                tags: [],
                metadata: {
                  sentiment: "neutral",
                  category: "general",
                  totalMessages: 0,
                  lastActivity: now
                }
              };
            }

            // Create enhanced message object with metadata
            const enhancedMessage = {
              id: `msg_${id}_${convo.messages.length}_${Date.now()}`,
              conversationId: id,
              role: chat.role,
              content: chat.content,
              timestamp: now,
              version: convo.messages.length,
              metadata: {
                sentiment: metadata.sentiment || "neutral",
                category: metadata.category || convo.metadata?.category || "general",
                tags: metadata.tags || [],
                confidence: metadata.confidence || null,
                edited: false,
                edited_at: null,
                ...metadata
              }
            };

            // Store message history for versioning
            await this.storeMessageHistory(id, enhancedMessage);

            // Update conversation
            convo.messages.push(enhancedMessage);
            convo.updated = now;
            convo.metadata.totalMessages = convo.messages.length;
            convo.metadata.lastActivity = now;

            // Update tags if provided
            if (metadata.tags?.length) {
              convo.tags = [...new Set([...convo.tags, ...metadata.tags])];
            }

            store.put(convo);

            await this.triggerHook('afterSave', { id, message: enhancedMessage });
            this.notify("save", { id, message: enhancedMessage });

            resolve(enhancedMessage);
          };

          req.onerror = () => {
            this.triggerHook('onError', { event: 'save', error: req.error });
            reject(req.error);
          };
        })
      } catch (error) {
        await this.triggerHook('onValidationError', { event: 'save', error });
        throw error
      }
    }

    /**
     * Store message in versioning history
     */
    async storeMessageHistory(conversationId, message) {
      const db = await this.dbPromise;
      const tx = db.transaction("messageHistory", "readwrite");
      const store = tx.objectStore("messageHistory");
      
      store.add({
        id: `history_${message.id}_${Date.now()}`,
        conversationId,
        messageId: message.id,
        timestamp: message.timestamp,
        version: message.version,
        operation: "create",
        data: message,
        changedBy: "system"
      });
    }

    /**
     * Edit an existing message with versioning
     */
    async editMessage(conversationId, messageId, newContent, metadata = {}) {
      try {
        await this.triggerHook('beforeSave', { conversationId, messageId, newContent });

        const store = await this.store("conversations", "readwrite");
        const req = store.get(conversationId);

        return new Promise((resolve, reject) => {
          req.onsuccess = async () => {
            const convo = req.result;
            if (!convo) {
              throw new Error("Conversation not found")
            }

            const messageIndex = convo.messages.findIndex(m => m.id === messageId);
            if (messageIndex === -1) {
              throw new Error("Message not found")
            }

            const oldMessage = convo.messages[messageIndex];
            const now = new Date().toISOString();

            // Store edit history
            await this.storeMessageHistory(conversationId, {
              ...oldMessage,
              content: newContent,
              metadata: { ...oldMessage.metadata, ...metadata },
              edited: true,
              edited_at: now
            });

            // Update the message
            convo.messages[messageIndex] = {
              ...oldMessage,
              content: newContent,
              metadata: { ...oldMessage.metadata, ...metadata, edited: true, edited_at: now },
              version: oldMessage.version + 1
            };

            convo.updated = now;

            store.put(convo);
            await this.triggerHook('afterSave', { conversationId, messageId, updated: convo.messages[messageIndex] });
            this.notify("messageEdited", { conversationId, messageId, updated: convo.messages[messageIndex] });

            resolve(convo.messages[messageIndex]);
          };

          req.onerror = () => reject(req.error);
        })
      } catch (error) {
        await this.triggerHook('onError', { event: 'editMessage', error });
        throw error
      }
    }

    /**
     * Get message history/versions
     */
    async getMessageHistory(conversationId, messageId) {
      const db = await this.dbPromise;
      const tx = db.transaction("messageHistory", "readonly");
      const store = tx.objectStore("messageHistory");
      const index = store.index("conversationId");
      const req = index.getAll(conversationId);

      return new Promise((resolve, reject) => {
        req.onsuccess = () => {
          const history = req.result.filter(h => h.messageId === messageId);
          resolve(history.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp)));
        };
        req.onerror = () => reject(req.error);
      })
    }

    /**
     * Create conversation snapshot for versioning
     */
    async createSnapshot(id, label = "") {
      const db = await this.dbPromise;
      const tx = db.transaction(["conversations", "snapshots"], "readwrite");
      const convoStore = tx.objectStore("conversations");
      const snapshotStore = tx.objectStore("snapshots");

      return new Promise((resolve, reject) => {
        const convoReq = convoStore.get(id);
        
        convoReq.onsuccess = () => {
          const convo = convoReq.result;
          if (!convo) {
            reject(new Error("Conversation not found"));
            return
          }

          const snapshot = {
            id: `snapshot_${id}_${Date.now()}`,
            conversationId: id,
            timestamp: new Date().toISOString(),
            label,
            data: JSON.parse(JSON.stringify(convo)) // Deep clone
          };

          const snapshotReq = snapshotStore.add(snapshot);
          
          snapshotReq.onsuccess = () => {
            this.notify("snapshotCreated", { conversationId: id, snapshotId: snapshot.id });
            resolve(snapshot);
          };
          
          snapshotReq.onerror = () => reject(snapshotReq.error);
        };

        convoReq.onerror = () => reject(convoReq.error);
      })
    }

    /**
     * Get all snapshots for a conversation
     */
    async getSnapshots(conversationId) {
      const db = await this.dbPromise;
      const tx = db.transaction("snapshots", "readonly");
      const store = tx.objectStore("snapshots");
      const index = store.index("conversationId");
      const req = index.getAll(conversationId);

      return new Promise((resolve, reject) => {
        req.onsuccess = () => {
          resolve(req.result.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)));
        };
        req.onerror = () => reject(req.error);
      })
    }

    /**
     * Restore conversation from snapshot
     */
    async restoreSnapshot(snapshotId) {
      const db = await this.dbPromise;
      const tx = db.transaction(["snapshots", "conversations"], "readwrite");
      const snapshotStore = tx.objectStore("snapshots");
      const convoStore = tx.objectStore("conversations");

      return new Promise((resolve, reject) => {
        const snapshotReq = snapshotStore.get(snapshotId);
        
        snapshotReq.onsuccess = () => {
          const snapshot = snapshotReq.result;
          if (!snapshot) {
            reject(new Error("Snapshot not found"));
            return
          }

          const restoreData = {
            ...snapshot.data,
            updated: new Date().toISOString()
          };

          const convoReq = convoStore.put(restoreData);
          
          convoReq.onsuccess = () => {
            this.notify("snapshotRestored", { conversationId: snapshot.conversationId, snapshotId });
            resolve(restoreData);
          };
          
          convoReq.onerror = () => reject(convoReq.error);
        };

        snapshotReq.onerror = () => reject(snapshotReq.error);
      })
    }

    /**
     * Load conversation
     */
    async load(id, limit) {
      try {
        await this.triggerHook('beforeLoad', { id, limit });

        const store = await this.store();
        const req = store.get(id);

        return new Promise((resolve, reject) => {
          req.onsuccess = async () => {
            const convo = req.result;

            if (!convo) {
              await this.triggerHook('afterLoad', { id, messages: [] });
              return resolve([])
            }

            const msgs = convo.messages;

            if (!limit) {
              await this.triggerHook('afterLoad', { id, messages: msgs });
              return resolve(msgs)
            }

            if (limit > 0) {
              await this.triggerHook('afterLoad', { id, messages: msgs.slice(0, limit) });
              resolve(msgs.slice(0, limit));
            } else {
              await this.triggerHook('afterLoad', { id, messages: msgs.slice(limit) });
              resolve(msgs.slice(limit));
            }
          };

          req.onerror = () => reject(req.error);
        })
      } catch (error) {
        await this.triggerHook('onError', { event: 'load', error });
        throw error
      }
    }

    /**
     * Delete conversation (soft delete)
     */
    async deleteConversation(id) {
      try {
        await this.triggerHook('beforeDelete', { id });

        const store = await this.store("conversations", "readwrite");
        const req = store.get(id);

        return new Promise((resolve, reject) => {
          req.onsuccess = () => {
            const convo = req.result;
            
            if (convo) {
              // Soft delete - mark as deleted instead of removing
              convo.deleted = true;
              convo.deleted_at = new Date().toISOString();
              store.put(convo);
            }

            this.notify("delete", { id });
            this.triggerHook('afterDelete', { id });
            resolve();
          };

          req.onerror = () => reject(req.error);
        })
      } catch (error) {
        await this.triggerHook('onError', { event: 'deleteConversation', error });
        throw error
      }
    }

    /**
     * Hard delete conversation (permanent)
     */
    async hardDeleteConversation(id) {
      const store = await this.store("conversations", "readwrite");
      store.delete(id);
      this.notify("hardDelete", { id });
    }

    /**
     * Restore deleted conversation
     */
    async restoreConversation(id) {
      const store = await this.store("conversations", "readwrite");
      const req = store.get(id);

      return new Promise((resolve, reject) => {
        req.onsuccess = () => {
          const convo = req.result;
          if (!convo) {
            reject(new Error("Conversation not found"));
            return
          }

          convo.deleted = false;
          delete convo.deleted_at;
          store.put(convo);

          this.notify("restored", { id });
          resolve(convo);
        };

        req.onerror = () => reject(req.error);
      })
    }

    /**
     * List conversations
     */
    async list() {
      const store = await this.store();
      const req = store.getAll();

      return new Promise((resolve, reject) => {
        req.onsuccess = () => {
          const data = req.result
            .filter(c => !c.deleted) // Exclude deleted
            .map(c => ({
              id: c.id,
              title: c.title,
              created: c.created,
              updated: c.updated,
              count: c.messages.length,
              tags: c.tags || [],
              metadata: c.metadata || {},
              preview: c.messages[c.messages.length - 1]?.content?.substring(0, 100) || ""
            }));

          resolve(data);
        };

        req.onerror = () => reject(req.error);
      })
    }

    /**
     * Get all deleted conversations
     */
    async listDeleted() {
      const store = await this.store();
      const req = store.getAll();

      return new Promise((resolve, reject) => {
        req.onsuccess = () => {
          const data = req.result
            .filter(c => c.deleted)
            .map(c => ({
              id: c.id,
              title: c.title,
              created: c.created,
              deleted_at: c.deleted_at,
              count: c.messages.length
            }));

          resolve(data);
        };

        req.onerror = () => reject(req.error);
      })
    }

    /**
     * Rename conversation
     */
    async renameConversation(id, title) {
      const store = await this.store("conversations", "readwrite");
      const req = store.get(id);

      return new Promise((resolve, reject) => {
        req.onsuccess = () => {
          const convo = req.result;
          if (!convo) return resolve()

          convo.title = title;
          convo.updated = new Date().toISOString();

          store.put(convo);
          this.notify("rename", { id, title });

          resolve();
        };

        req.onerror = () => reject(req.error);
      })
    }

    /**
     * Add tags to conversation
     */
    async addTags(id, tags) {
      const store = await this.store("conversations", "readwrite");
      const req = store.get(id);

      return new Promise((resolve, reject) => {
        req.onsuccess = () => {
          const convo = req.result;
          if (!convo) return resolve()

          convo.tags = [...new Set([...convo.tags || [], ...tags])];
          convo.updated = new Date().toISOString();

          store.put(convo);
          this.notify("tagsAdded", { id, tags: convo.tags });

          resolve(convo.tags);
        };

        req.onerror = () => reject(req.error);
      })
    }

    /**
     * Remove tags from conversation
     */
    async removeTags(id, tags) {
      const store = await this.store("conversations", "readwrite");
      const req = store.get(id);

      return new Promise((resolve, reject) => {
        req.onsuccess = () => {
          const convo = req.result;
          if (!convo) return resolve()

          convo.tags = (convo.tags || []).filter(t => !tags.includes(t));
          convo.updated = new Date().toISOString();

          store.put(convo);
          this.notify("tagsRemoved", { id, tags: convo.tags });

          resolve(convo.tags);
        };

        req.onerror = () => reject(req.error);
      })
    }

    /**
     * Get meta information about conversation
     */
    async getMeta(id) {
      const store = await this.store();
      const req = store.get(id);

      return new Promise((resolve, reject) => {
        req.onsuccess = () => {
          const c = req.result;

          if (!c) return resolve(null)

          resolve({
            id: c.id,
            title: c.title,
            created: c.created,
            updated: c.updated,
            messages: c.messages.length,
            tags: c.tags || [],
            metadata: c.metadata || {},
            deleted: c.deleted || false
          });
        };

        req.onerror = () => reject(req.error);
      })
    }

    /**
     * Search conversations
     */
    async search(keyword) {
      try {
        await this.triggerHook('beforeSearch', { keyword });

        const store = await this.store();
        const req = store.getAll();

        return new Promise((resolve, reject) => {
          req.onsuccess = () => {
            const results = [];

            req.result
              .filter(convo => !convo.deleted)
              .forEach(convo => {
                const matches = convo.messages.filter(m =>
                  m.content.toLowerCase().includes(keyword.toLowerCase())
                );

                if (matches.length) {
                  results.push({
                    id: convo.id,
                    title: convo.title,
                    messages: matches,
                    matchCount: matches.length
                  });
                }
              });

            this.triggerHook('afterSearch', { keyword, results });
            resolve(results);
          };

          req.onerror = () => reject(req.error);
        })
      } catch (error) {
        await this.triggerHook('onError', { event: 'search', error });
        throw error
      }
    }

    /**
     * Export conversations
     */
    async export(format = 'json') {
      try {
        await this.triggerHook('beforeExport', { format });

        const store = await this.store();
        const req = store.getAll();

        return new Promise((resolve, reject) => {
          req.onsuccess = async () => {
            const data = req.result.filter(c => !c.deleted);
            let exportData;

            switch (format.toLowerCase()) {
              case 'json':
                exportData = JSON.stringify(data, null, 2);
                break
              case 'csv':
                exportData = this.convertToCSV(data);
                break
              case 'markdown':
                exportData = this.convertToMarkdown(data);
                break
              default:
                throw new Error(`Unsupported format: ${format}`)
            }

            const blob = new Blob([exportData], {
              type: this.getMimeType(format)
            });

            await this.triggerHook('afterExport', { format, size: blob.size });
            resolve(blob);
          };

          req.onerror = () => reject(req.error);
        })
      } catch (error) {
        await this.triggerHook('onError', { event: 'export', error });
        throw error
      }
    }

    /**
     * Convert data to CSV format
     */
    convertToCSV(conversations) {
      let csv = "ConversationID,Title,Created,Updated,TotalMessages,Tags,Preview\n";

      conversations.forEach(convo => {
        const preview = convo.messages[convo.messages.length - 1]?.content?.replace(/"/g, '""') || "";
        const tags = (convo.tags || []).join(";");
        csv += `"${convo.id}","${convo.title}","${convo.created}","${convo.updated}",${convo.messages.length},"${tags}","${preview}"\n`;
      });

      return csv
    }

    /**
     * Convert data to Markdown format
     */
    convertToMarkdown(conversations) {
      let markdown = "# Conversations Export\n\n";

      conversations.forEach(convo => {
        markdown += `## ${convo.title}\n`;
        markdown += `**ID:** ${convo.id}\n`;
        markdown += `**Created:** ${convo.created}\n`;
        markdown += `**Messages:** ${convo.messages.length}\n`;
        markdown += `**Tags:** ${(convo.tags || []).join(", ") || "None"}\n\n`;

        markdown += "### Messages\n";
        convo.messages.forEach(msg => {
          markdown += `**${msg.role.toUpperCase()}** (${msg.timestamp}):\n`;
          markdown += `${msg.content}\n\n`;
        });

        markdown += "---\n\n";
      });

      return markdown
    }

    /**
     * Get MIME type for export format
     */
    getMimeType(format) {
      const types = {
        json: "application/json",
        csv: "text/csv",
        markdown: "text/markdown",
        md: "text/markdown"
      };
      return types[format.toLowerCase()] || "text/plain"
    }

    /**
     * Import conversations
     */
    async import(data) {
      const store = await this.store("conversations", "readwrite");

      return new Promise((resolve, reject) => {
        const promises = [];

        data.forEach(convo => {
          const req = store.put(convo);
          promises.push(new Promise((res, rej) => {
            req.onsuccess = () => res();
            req.onerror = () => rej(req.error);
          }));
        });

        Promise.all(promises)
          .then(() => {
            this.notify("import", data);
            this.triggerHook('afterExport', { action: 'import', count: data.length });
            resolve();
          })
          .catch(reject);
      })
    }

    /**
     * Clear all conversations (dangerous!)
     */
    async clear() {
      const store = await this.store("conversations", "readwrite");
      store.clear();
      this.notify("cleared", {});
    }

  }

  // Export for CommonJS and ES6
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ContextSDK };
  }

  exports.ContextSDK = ContextSDK;

}));
