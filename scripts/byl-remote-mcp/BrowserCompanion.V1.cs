// Windows local-consent host. No remote approval command.
using System;
using System.IO;
using System.IO.Pipes;
using System.Diagnostics;
using System.Drawing;
using System.Text;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using System.Windows.Forms;
using Microsoft.Win32.SafeHandles;
class BrowserCompanion : Form {
 const string PipeName="BYL-DC-Interactive-V1";
 const int MaxFrame=65536;
 static readonly JavaScriptSerializer Json=new JavaScriptSerializer{MaxJsonLength=MaxFrame,RecursionLimit=32};
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool GetNamedPipeClientSessionId(SafePipeHandle h,out uint s);
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool GetNamedPipeServerSessionId(SafePipeHandle h,out uint s);
 [DllImport("user32.dll",SetLastError=true)]static extern IntPtr OpenInputDesktop(uint f,bool i,uint a);
 [DllImport("user32.dll",SetLastError=true)]static extern bool GetUserObjectInformation(IntPtr h,int x,StringBuilder b,int l,out int n);
 [DllImport("user32.dll")]static extern bool CloseDesktop(IntPtr h);
 static bool Unlocked(){IntPtr h=OpenInputDesktop(0,false,1);if(h==IntPtr.Zero)return false;try{var b=new StringBuilder(128);int n;return GetUserObjectInformation(h,2,b,256,out n)&&b.ToString()=="Default";}finally{CloseDesktop(h);}}
 static int Session(){return Process.GetCurrentProcess().SessionId;}
 static bool HasSid(WindowsIdentity i,SecurityIdentifier sid){return i.User.Equals(sid)||(i.Groups!=null&&i.Groups.Contains(sid));}
 static byte[] Exact(Stream p,int len,int timeoutMs){byte[] b=new byte[len];int n=0;while(n<len){var task=p.ReadAsync(b,n,len-n);if(!task.Wait(timeoutMs))throw new IOException("PIPE_TIMEOUT");int r=task.Result;if(r==0)throw new IOException("PIPE_DISCONNECTED");n+=r;}return b;}
 static string Read(Stream p,int timeoutMs=10000){int len=BitConverter.ToInt32(Exact(p,4,timeoutMs),0);if(len<1||len>MaxFrame)throw new IOException("FRAME_SIZE");return new UTF8Encoding(false,true).GetString(Exact(p,len,timeoutMs));}
 static void Write(Stream p,string s){byte[] b=Encoding.UTF8.GetBytes(s);if(b.Length<1||b.Length>MaxFrame)throw new IOException("FRAME_SIZE");byte[] h=BitConverter.GetBytes(b.Length);p.Write(h,0,4);p.Write(b,0,b.Length);p.Flush();}
 static Dictionary<string,object> Obj(object v){var d=v as Dictionary<string,object>;if(d==null)throw new Exception("INVALID_MESSAGE");return d;}
 static void Pin(string dir,string name,string expected){using(var h=SHA256.Create())using(var f=File.OpenRead(Path.Combine(dir,name)))if(BitConverter.ToString(h.ComputeHash(f)).Replace("-","")!=expected)throw new Exception("SOURCE_HASH");}
 static void Pins(string dir){
 Pin(dir,"browser-approved-runtime.mjs","D37090BED875D7054521AF53997E55587CA72673E937DE921E5884743E4017D5");
 Pin(dir,"browser-approved-device.mjs","6161457C92F900C312A160B9AE4EFA81B91F3E3A5A0F3B220DCE8A5B69B62B00");
 Pin(dir,"browser-approved-driver.mjs","29347ACC44BD64503828B7D95B6C129A87D289DDA5DE9103E0791704BD5D0CB4");
 Pin(dir,"browser-approved-submit.mjs","68911C78DE7B2FC52A1EC722040480C89826326906BE0D90535882BCD57F6AD1");
 Pin(dir,"browser-approved-plan.mjs","ED5870DBF24105CCBDB9ED6D0C1C9F3CAEEBCC5AE2BD1D09867BEE30361C00AE");
 Pin(dir,"package-lock.json","2788097AB4111D6FE22F4C8BBC1821B0ADD097DE9A0739868A664DA7A33CBA2E");
 }
 readonly string config,node,dir; readonly SecurityIdentifier service;
 readonly object sendLock=new object();
 readonly TaskCompletionSource<string> pending=new TaskCompletionSource<string>(),terminal=new TaskCompletionSource<string>();
 Process child;NamedPipeServerStream pipe;bool stopping,ready,approved;string requestId;
 Label state=new Label();TextBox preview=new TextBox();Button approve=new Button(),revoke=new Button();
 System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer();
 BrowserCompanion(string cfg,string nodeExe,string serviceSid){config=Path.GetFullPath(cfg);node=Path.GetFullPath(nodeExe);dir=AppDomain.CurrentDomain.BaseDirectory;service=new SecurityIdentifier(serviceSid);
 // Production uses dedicated per-service SID, never a shared LocalService SID.
 if(!service.Value.StartsWith("S-1-5-80-"))throw new Exception("DEDICATED_SERVICE_SID_REQUIRED");
 if(!File.Exists(config)||!File.Exists(node)||Path.GetFileName(node)!="node.exe")throw new Exception("LOCAL_CONFIG");
 Text="BYL DC Interactive Desktop V1.0 — local approval";ClientSize=new Size(850,570);StartPosition=FormStartPosition.CenterScreen;
 state.SetBounds(16,12,818,48);state.Text="Waiting for signed request";Controls.Add(state);
 preview.SetBounds(16,65,818,420);preview.Multiline=true;preview.ReadOnly=true;preview.ScrollBars=ScrollBars.Both;preview.WordWrap=false;Controls.Add(preview);
 approve.SetBounds(16,500,260,46);approve.Text="Approve this exact plan once";approve.Enabled=false;Controls.Add(approve);
 revoke.SetBounds(290,500,160,46);revoke.Text="Revoke / stop";revoke.Enabled=false;Controls.Add(revoke);
 approve.Click+=(s,e)=>{if(!stopping&&ready&&!approved&&Unlocked()){approved=true;approve.Enabled=false;Send("HEARTBEAT");Send("APPROVE|"+requestId);}else StopRequest();};
 revoke.Click+=(s,e)=>StopRequest();
 timer.Interval=500;timer.Tick+=(s,e)=>{if(stopping)return;if(Unlocked())Send("HEARTBEAT");else StopRequest();};
 Shown+=(s,e)=>Start();FormClosing+=(s,e)=>{stopping=true;timer.Stop();try{Send("REVOKE");if(child!=null&&!child.HasExited)child.StandardInput.Close();}catch{}try{if(pipe!=null)pipe.Dispose();}catch{}};
 }
 void StopRequest(){approve.Enabled=false;ready=false;Send("REVOKE");}
 void Send(string value){lock(sendLock){if(child==null||child.HasExited)return;try{child.StandardInput.WriteLine(value);child.StandardInput.Flush();}catch{}}}
 void Start(){try{Pins(dir);var psi=new ProcessStartInfo(node,"\""+Path.Combine(dir,"browser-approved-runtime.mjs")+"\" \""+config+"\""){UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,CreateNoWindow=true,WorkingDirectory=dir};
 child=new Process{StartInfo=psi,EnableRaisingEvents=true};child.OutputDataReceived+=(s,e)=>{if(e.Data!=null&&!stopping)try{BeginInvoke(new Action(()=>Receive(e.Data)));}catch{}};
 child.ErrorDataReceived+=(s,e)=>{};child.Exited+=(s,e)=>{if(!stopping)try{BeginInvoke(new Action(()=>{approve.Enabled=false;ready=false;state.Text="Engine disconnected";pending.TrySetCanceled();terminal.TrySetCanceled();}));}catch{}};
 child.Start();child.BeginOutputReadLine();child.BeginErrorReadLine();timer.Start();Task.Run((Action)Serve);
 }catch{state.Text="Local start denied";approve.Enabled=false;}}
 void Receive(string line){try{if(line.Length>MaxFrame)throw new Exception("FRAME");var msg=Obj(Json.DeserializeObject(line));string kind=(string)msg["kind"];if(kind=="ready")return;
 if(kind=="pending"){var value=Obj(msg["value"]);var data=Obj(value["preview"]);requestId=(string)data["id"];var review=new StringBuilder();review.AppendLine("Request: "+requestId);review.AppendLine("Requester: "+(string)data["principalHash"]);var ops=data["plan"] as object[];if(ops==null)throw new Exception("INVALID_PREVIEW");for(int i=0;i<ops.Length;i++)review.AppendLine((i+1)+". "+Json.Serialize(ops[i]));preview.Text=review.ToString();state.Text="Review the exact plan and files before approving. "+requestId;ready=true;revoke.Enabled=true;approve.Enabled=Unlocked();pending.TrySetResult(Json.Serialize(value["receipt"]));return;}
 if(kind=="terminal"){ready=false;approve.Enabled=false;revoke.Enabled=false;var v=Obj(msg["value"]);var receipt=Obj(v["receipt"]);state.Text=(string)Obj(receipt["body"])["event"];terminal.TrySetResult(Json.Serialize(v));return;}
 if(kind=="fatal")throw new Exception("ENGINE_DENIED");
 }catch{ready=false;approve.Enabled=false;revoke.Enabled=false;state.Text="Request denied";Send("REVOKE");pending.TrySetCanceled();terminal.TrySetCanceled();}}
 void Serve(){try{var security=new PipeSecurity();security.SetAccessRuleProtection(true,false);
 using(var self=WindowsIdentity.GetCurrent())security.AddAccessRule(new PipeAccessRule(self.User,PipeAccessRights.FullControl,AccessControlType.Allow));
 security.AddAccessRule(new PipeAccessRule(new SecurityIdentifier("S-1-5-18"),PipeAccessRights.FullControl,AccessControlType.Allow));
 security.AddAccessRule(new PipeAccessRule(service,PipeAccessRights.ReadWrite|PipeAccessRights.Synchronize,AccessControlType.Allow));
 using(var p=new NamedPipeServerStream(PipeName,PipeDirection.InOut,1,PipeTransmissionMode.Byte,PipeOptions.Asynchronous,4096,4096,security)){
 pipe=p;var w=p.BeginWaitForConnection(null,null);if(!w.AsyncWaitHandle.WaitOne(300000))throw new IOException("CONNECT_TIMEOUT");p.EndWaitForConnection(w);
 uint session;if(!GetNamedPipeClientSessionId(p.SafePipeHandle,out session)||session!=0)throw new IOException("PEER_SESSION");
 if(Read(p)!="BYL_BROWSER_PLAN_V1")throw new IOException("HELLO");bool allowed=false;p.RunAsClient(()=>{using(var i=WindowsIdentity.GetCurrent(true))allowed=i!=null&&HasSid(i,service);});if(!allowed)throw new IOException("PEER_IDENTITY");
 string envelope=Read(p);if(envelope.Length>32760||envelope.Contains("\r")||envelope.Contains("\n"))throw new IOException("ENVELOPE");
 Send("REQUEST|"+envelope);if(!pending.Task.Wait(10000))throw new IOException("PENDING_TIMEOUT");Write(p,pending.Task.Result);
 // Remote side has no approval path. Any additional bytes or disconnect revoke.
 var buffer=new byte[1];Task<int> lost=p.ReadAsync(buffer,0,1);
 int first=Task.WaitAny(new Task[]{terminal.Task,lost},300000);
 if(first!=0){Send("PIPE_LOST");return;}
 Write(p,terminal.Task.Result);
 }}catch{Send("PIPE_LOST");}finally{pipe=null;}}
 static int Relay(){if(Session()!=0)throw new Exception("RELAY_SESSION");string envelope=Console.ReadLine();if(String.IsNullOrEmpty(envelope)||envelope.Length>32760)throw new Exception("ENVELOPE");
 using(var p=new NamedPipeClientStream(".",PipeName,PipeAccessRights.ReadWrite,PipeOptions.Asynchronous,TokenImpersonationLevel.Impersonation,HandleInheritability.None)){
 p.Connect(15000);uint s;if(!GetNamedPipeServerSessionId(p.SafePipeHandle,out s)||s!=1)throw new IOException("SERVER_SESSION");Write(p,"BYL_BROWSER_PLAN_V1");Write(p,envelope);Console.WriteLine(Read(p));Console.Out.Flush();Console.WriteLine(Read(p,300000));Console.Out.Flush();return 0;}}
 [STAThread]static int Main(string[] a){try{if(a.Length==1&&a[0]=="--relay")return Relay();if(a.Length!=4||a[0]!="--companion"||Session()!=1||!Environment.UserInteractive)return 3;Application.EnableVisualStyles();Application.Run(new BrowserCompanion(a[1],a[2],a[3]));return 0;}catch{Console.Error.WriteLine("BROWSER_COMPANION_DENIED");return 1;}}
}
