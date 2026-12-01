const form = document.getElementById("transaction-form");
form.addEventListener("submit", function(event){
    event.preventDefault();

    const description = document.getElementById("description").value;
    const amount = document.getElementById("amount").value;
    const type =document.getElementById("type").value;
    
    const list = document.getElementById("transaction-list");
    const item = document.createElement("li");
    item.textContent=description + " : $" + amount + " (" + type + ")";
    list.appendChild(item);

    form.reset(); 
});