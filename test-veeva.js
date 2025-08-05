// Load environment variables
require('dotenv').config({ path: '.env.prod' });

// Get command line arguments
const args = process.argv.slice(2);
const filterType = args[0] || 'all'; // 'all' or 'my_documents'

async function testVeevaConnection() {
  try {
    console.log('Testing Veeva Vault connection...');
    console.log('Base URL:', process.env.VEEVA_BASE_URL);
    console.log('Username:', process.env.VEEVA_USERNAME);
    
    // Test authentication
    const authResponse = await fetch(`${process.env.VEEVA_BASE_URL}/api/v25.1/auth`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        username: process.env.VEEVA_USERNAME,
        password: process.env.VEEVA_PASSWORD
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

    console.log('✅ Authentication successful');
    console.log('Session ID:', authData.sessionId ? 'Received' : 'Not found');

    // Test document listing based on filter type
    let endpoint = `${process.env.VEEVA_BASE_URL}/api/v25.1/objects/documents`;
    if (filterType === 'my_documents') {
      endpoint += '?named_filter=Favorites';
      console.log('\n--- Testing "Favorites Filter ---');
    } else {
      console.log('\n--- Testing All Documents ---');
    }

    console.log('Calling endpoint:', endpoint);

    const documentsResponse = await fetch(endpoint, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${authData.sessionId}`,
        'Content-Type': 'application/json',
      }
    });

    if (!documentsResponse.ok) {
      const errorData = await documentsResponse.json();
      throw new Error(`Document listing failed: ${errorData.responseStatus} - ${errorData.errors?.[0]?.message || documentsResponse.statusText}`);
    }

    const documentsData = await documentsResponse.json();
    
    if (filterType === 'my_documents') {
      console.log('Raw response for My Documents:', JSON.stringify(documentsData, null, 2));
    }
    
    if (documentsData.responseStatus !== 'SUCCESS') {
      throw new Error(`Document listing failed: ${documentsData.responseStatus} - ${documentsData.errors?.[0]?.message || 'Unknown error'}`);
    }

    console.log('✅ Document listing successful');
    console.log('Found documents:', documentsData.documents?.length || documentsData.data?.length || 0);
    
    const documents = documentsData.documents || documentsData.data || [];
    if (documents && documents.length > 0) {
      console.log('Documents in Veeva Vault:');
      documents.forEach((docWrapper, index) => {
        const doc = docWrapper.document || docWrapper; // Handle both nested and flat structures
        console.log(`  ${index + 1}. ${doc.name__v || doc.filename__v || 'Unknown'} (${doc.id})`);
        console.log(`     Type: ${doc.format__v || 'Unknown'}`);
        console.log(`     Size: ${doc.size__v || 'Unknown'} bytes`);
        console.log(`     Status: ${doc.status__v || 'Unknown'}`);
        console.log(`     Document Type: ${doc.type__v || 'Unknown'}`);
        console.log(`     Created By: ${doc.created_by__v || 'Unknown'}`);
        console.log(`     Version: ${doc.version_id || 'Unknown'}`);
        console.log('');
      });
    } else {
      console.log('No documents found in Veeva Vault');
    }
    
    // After listing documents, test fetching thumbnails for each
    if (documents && documents.length > 0) {
      console.log('\n--- Testing Thumbnails for Each Document ---');
      for (const docWrapper of documents) {
        const doc = docWrapper.document || docWrapper;
        const docId = doc.id;
        const major = doc.major_version_number__v;
        const minor = doc.minor_version_number__v;
        const thumbUrl = `${process.env.VEEVA_BASE_URL}/api/v25.1/objects/documents/${docId}/versions/${major}/${minor}/thumbnail`;
        console.log(`Testing thumbnailUrl: ${thumbUrl}`);
        const thumbRes = await fetch(thumbUrl, {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${authData.sessionId}`
          }
        });
        console.log(`Document ${docId} (v${major}.${minor}) thumbnail status: ${thumbRes.status}`);
        if (thumbRes.status === 200) {
          const contentType = thumbRes.headers.get('content-type');
          console.log('  ✅ Thumbnail exists! Content-Type:', contentType);
        } else {
          console.log('  ❌ No thumbnail for this document/version.');
        }
      }
    }
    
  } catch (error) {
    console.error('❌ Error connecting to Veeva Vault:', error.message);
    console.error('Full error:', error);
  }
}

testVeevaConnection(); 