/*
Copyright 2025 Adobe. All rights reserved.
This file is licensed to you under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License. You may obtain a copy
of the License at http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software distributed under
the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
OF ANY KIND, either express or implied. See the License for the specific language
governing permissions and limitations under the License.
*/

const DamProvider = require("../DamProvider");

class VeevaDamProvider extends DamProvider {
  constructor(params, logger, runtimeUrl = null) {
    super(params, logger);
    this.baseUrl = params.VEEVA_BASE_URL;
    this.username = params.VEEVA_USERNAME;
    this.password = params.VEEVA_PASSWORD;
    this.sessionId = null;
    this.runtimeUrl = runtimeUrl || 'https://3399078-929cyanangelfish.adobeio-static.net/api/v1/web/genstudio-external-dam-app';
  }

  async authenticate() {
    try {
      // Veeva Vault uses username/password authentication
      const authResponse = await fetch(`${this.baseUrl}/api/v25.1/auth`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          username: this.username,
          password: this.password
        })
      });

      if (!authResponse.ok) {
        const errorData = await authResponse.json();
        throw new Error(`Authentication failed: ${errorData.responseStatus} - ${errorData.errors?.[0]?.message || authResponse.statusText}`);
      }

      const authData = await authResponse.json();
      if (authData.responseStatus !== 'SUCCESS') {
        throw new Error(`Authentication failed: ${authData.responseStatus} - ${authData.errors?.[0]?.message || 'Unknown error'}`);
      }

      this.sessionId = authData.sessionId;
      this.logger.info("Successfully authenticated with Veeva Vault");
    } catch (error) {
      this.logger.error(`Authentication error: ${error.message}`);
      throw error;
    }
  }

  async makeVeevaRequest(endpoint, options = {}) {
    if (!this.sessionId) {
      await this.authenticate();
    }

    const response = await fetch(`${this.baseUrl}${endpoint}`, {
      ...options,
      headers: {
        'Authorization': `Bearer ${this.sessionId}`,
        'Content-Type': 'application/json',
        ...options.headers
      }
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(`Veeva API error: ${response.status} - ${errorData.errors?.[0]?.message || response.statusText}`);
    }

    const data = await response.json();
    if (data.responseStatus !== 'SUCCESS') {
      throw new Error(`Veeva API error: ${data.responseStatus} - ${data.errors?.[0]?.message || 'Unknown error'}`);
    }

    return data;
  }

  // Fetch thumbnail from Veeva Vault API and return as data URL
  async getThumbnailUrl(documentId, majorVersion, minorVersion) {
    try {
      // Ensure we have a valid session
      if (!this.sessionId) {
        await this.authenticate();
      }

      // Call the Veeva Vault API to get the thumbnail
      const thumbUrl = `${this.baseUrl}/api/v25.1/objects/documents/${documentId}/versions/${majorVersion}/${minorVersion}/thumbnail`;
      
      const response = await fetch(thumbUrl, {
        headers: {
          'Authorization': `Bearer ${this.sessionId}`,
        }
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch thumbnail: ${response.status} - ${response.statusText}`);
      }

      // Get the image data
      const arrayBuffer = await response.arrayBuffer();
      const contentType = response.headers.get('content-type') || 'image/png';
      
      // Convert to data URL (like S3 pre-signed URLs)
      const buffer = Buffer.from(arrayBuffer);
      const dataUrl = `data:${contentType};base64,${buffer.toString('base64')}`;
      
      this.logger.info(`Thumbnail fetched successfully for document ${documentId}`);
      return dataUrl;
      
    } catch (error) {
      this.logger.error(`Error fetching thumbnail for document ${documentId}: ${error.message}`);
      // Return a placeholder or empty string if thumbnail fetch fails
      return '';
    }
  }

  // Construct a direct Veeva URL for the thumbnail with authentication
  constructThumbnailUrl(documentId, majorVersion, minorVersion) {
    // Use the same direct approach as files
    return `${this.baseUrl}/api/v25.1/objects/documents/${documentId}/versions/${majorVersion}/${minorVersion}/thumbnail`;
  }

  // Construct a direct Veeva URL for the file download with authentication
  constructDownloadUrl(documentId) {
    // Generate a direct Veeva URL that includes authentication
    return `${this.baseUrl}/api/v25.1/objects/documents/${documentId}/file`;
  }

  async searchAssets(params) {
    this.logger.info("Searching assets in Veeva Vault");
    
    try {
      // Ensure we have a valid session
      if (!this.sessionId) {
        await this.authenticate();
      }
      
      // Default to Favorites
      let queryParams = '?named_filter=Favorites';
      if (params.filter === 'all') {
        queryParams = '';
      }
      
      // Use the correct Veeva Vault API endpoint to retrieve documents
      const documentsResponse = await this.makeVeevaRequest(`/api/v25.1/objects/documents${queryParams}`, {
        method: 'GET'
      });

      // The API returns documents in a 'documents' array, each wrapped in a 'document' object
      const documents = documentsResponse.documents || documentsResponse.data || [];
      
      // Process documents and fetch thumbnails (like S3 does)
      const assets = await Promise.all(documents.map(async (docWrapper) => {
        const doc = docWrapper.document || docWrapper; // Handle both nested and flat structures
        
        // Fetch thumbnail from Veeva Vault API (like S3 getThumbnailUrl)
        const thumbnailUrl = await this.getThumbnailUrl(doc.id, doc.major_version_number__v, doc.minor_version_number__v);
        
        return {
          id: doc.id,
          name: doc.name__v || doc.filename__v || 'Unknown',
          fileType: this.getFileTypeFromDocument(doc),
          size: doc.size__v || 0,
          thumbnailUrl: thumbnailUrl,
          url: this.constructDownloadUrl(doc.id),
          dateCreated: doc.document_creation_date__v || doc.created_date__v || new Date().toISOString(),
          dateModified: doc.version_modified_date__v || doc.modified_date__v || new Date().toISOString(),
          metadata: {
            contentType: doc.format__v || 'application/octet-stream',
            size: doc.size__v || 0,
            status: doc.status__v,
            lifecycle: doc.lifecycle__v,
            documentType: doc.type__v,
            documentSubtype: doc.subtype__v,
            createdBy: doc.created_by__v,
            versionId: doc.version_id,
            filename: doc.filename__v,
            documentNumber: doc.document_number__v,
            pages: doc.pages__v,
            ...doc
          },
        };
      }));

      this.logger.info(`Found ${assets.length} assets in Veeva Vault`);

      return {
        statusCode: 200,
        body: { 
          assets: assets,
          availableFileTypes: [...new Set(assets.map(asset => asset.fileType).filter(type => type && type !== 'UNKNOWN'))].sort()
        },
      };
    } catch (error) {
      this.logger.error(`Error searching assets: ${error.message}`);
      throw error;
    }
  }

  getFileTypeFromDocument(doc) {
    // Extract file type from document properties
    const fileName = doc.filename__v || doc.name__v || '';
    const extension = fileName.split('.').pop()?.toUpperCase();
    
    if (extension) {
      return extension;
    }
    
    // Fallback based on content type
    const contentType = doc.format__v || '';
    if (contentType.includes('image/')) return 'IMAGE';
    if (contentType.includes('pdf')) return 'PDF';
    if (contentType.includes('video/')) return 'VIDEO';
    if (contentType.includes('wordprocessingml')) return 'DOCX';
    if (contentType.includes('spreadsheetml')) return 'XLSX';
    if (contentType.includes('presentationml')) return 'PPTX';
    
    return 'UNKNOWN';
  }

  async doGetAssetUrl(params) {
    this.logger.info("Getting download URL for asset", params.assetId);
    
    try {
      // Return the direct Veeva URL
      const directUrl = this.constructDownloadUrl(params.assetId);
      
      return { 
        statusCode: 200, 
        body: { url: directUrl } 
      };
    } catch (error) {
      this.logger.error(`Error getting asset URL: ${error.message}`);
      throw error;
    }
  }

  async doGetAssetMetadata(params) {
    this.logger.info("Getting metadata for asset", params.assetId);
    
    try {
      // Use the correct Veeva Vault API endpoint for getting specific document metadata
      // The endpoint is: /api/v25.1/objects/documents/{doc_id}
      const metadataResponse = await this.makeVeevaRequest(`/api/v25.1/objects/documents/${params.assetId}`, {
        method: 'GET'
      });

      const document = metadataResponse.data;

      return {
        statusCode: 200,
        body: {
          metadata: {
            contentType: document.format__v,
            contentLength: document.size__v,
            lastModified: document.version_modified_date__v,
            status: document.status__v,
            lifecycle: document.lifecycle__v,
            documentType: document.type__v,
            documentSubtype: document.subtype__v,
            createdBy: document.created_by__v,
            versionId: document.version_id,
            filename: document.filename__v,
            documentNumber: document.document_number__v,
            pages: document.pages__v,
            ...document
          },
        },
      };
    } catch (error) {
      this.logger.error(`Error getting asset metadata: ${error.message}`);
      throw error;
    }
  }
}

module.exports = VeevaDamProvider; 